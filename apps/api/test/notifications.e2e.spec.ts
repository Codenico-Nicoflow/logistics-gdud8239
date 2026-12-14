/**
 * Who a notification reaches (by role and by world, never a stand-in, never someone deactivated, never the
 * person who caused it), that a dedupe key sends once, that a late fix marks it טופל, and that the bell shows
 * each person only their own.
 */
import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import type { Role } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { useBodyParsers } from '../src/common/body-parsers';
import { appValidationPipe } from '../src/common/validation-pipe';
import { PrismaService } from '../src/prisma/prisma.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { runAsBattalion } from '../src/tenancy/tenant-context';
import { ownerExec } from './owner';

const HOME = '00000000-0000-4000-8000-000000008239';
const PASSWORD = 'e2e-notify-pass-123';

type Person = { key: string; role: Role; armory?: boolean; qm?: boolean; inactive?: boolean };
const PEOPLE: Person[] = [
  { key: 'admin', role: 'admin' },
  { key: 'armory', role: 'logistics', armory: true, qm: false },
  { key: 'qm', role: 'logistics', armory: false, qm: true },
  { key: 'both', role: 'logistics', armory: true, qm: true },
  { key: 'viewer', role: 'viewer' },
  { key: 'gone', role: 'logistics', armory: true, inactive: true },
];

let app: NestExpressApplication;
let prisma: PrismaService;
let notifications: NotificationsService;
const ids: Record<string, string> = {};
const jars: Record<string, string> = {};

const name = (key: string): string => `e2e_notify_${key}`;
const http = (method: 'get' | 'post', url: string, jar: string) => request(app.getHttpServer())[method](`/api${url}`).set('Cookie', jar);
const asHome = <T>(fn: () => Promise<T>): Promise<T> => runAsBattalion(HOME, fn);

async function login(username: string): Promise<string> {
  const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password: PASSWORD }).expect(200);
  return (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
}

async function recipientsOf(type: string, dedupeKey: string): Promise<string[]> {
  const rows = await asHome(() => prisma.notification.findMany({ where: { type, dedupeKey }, select: { userId: true } }));
  const byId = new Map(Object.entries(ids).map(([k, v]) => [v, k]));
  return rows.map((r) => byId.get(r.userId) ?? 'someone-else').sort();
}

beforeAll(async () => {
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>();
  useBodyParsers(app);
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(appValidationPipe());
  await app.init();
  prisma = app.get(PrismaService);
  notifications = app.get(NotificationsService);

  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_notify_%'`);
  // Earlier runs of other suites may have left real admins in 8239; the assertions below only look at ours.
  const hash = bcrypt.hashSync(PASSWORD, 12);
  for (const p of PEOPLE) {
    const u = await asHome(() =>
      prisma.user.create({
        data: {
          username: name(p.key),
          displayName: p.key,
          role: p.role,
          battalionId: HOME,
          passwordHash: hash,
          isActive: !p.inactive,
          ...(p.armory !== undefined ? { armoryAccess: p.armory } : {}),
          ...(p.qm !== undefined ? { quartermasterAccess: p.qm } : {}),
        },
      }),
    );
    ids[p.key] = u.id;
  }
  const standIn = await asHome(() =>
    prisma.user.create({
      data: { username: name('standin'), displayName: 'standin', role: 'admin', battalionId: HOME, passwordHash: hash, actsForId: ids.admin },
    }),
  );
  ids.standin = standIn.id;
  jars.admin = await login(name('admin'));
  jars.armory = await login(name('armory'));
});

afterAll(async () => {
  await ownerExec(`DELETE FROM notifications WHERE dedupe_key LIKE 'e2e-%'`);
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_notify_%'`);
  await app.close();
});

const ours = (keys: string[]): string[] => keys.filter((k) => k !== 'someone-else');

describe('who gets a notification', () => {
  it('sends an armory one to armory staff and admins, never to a stand-in, a viewer or someone deactivated', async () => {
    await asHome(() => notifications.notify({ type: 'MESAKEM_NOT_FINISHED', audience: ['armory', 'admins'], title: 't', body: 'b', dedupeKey: 'e2e-armory' }));
    expect(ours(await recipientsOf('MESAKEM_NOT_FINISHED', 'e2e-armory'))).toEqual(['admin', 'armory', 'both']);
  });

  it('sends a quartermaster one to quartermaster staff and admins, and skips the person who caused it', async () => {
    await asHome(() =>
      notifications.notify({ type: 'QM_COUNT_MISSING', audience: ['quartermaster', 'admins'], title: 't', body: 'b', dedupeKey: 'e2e-qm', exceptUserId: ids.qm }),
    );
    expect(ours(await recipientsOf('QM_COUNT_MISSING', 'e2e-qm'))).toEqual(['admin', 'both']);
  });

  it('sends a key once per person, however often it is asked', async () => {
    const again = await asHome(() =>
      notifications.notify({ type: 'MESAKEM_NOT_FINISHED', audience: ['armory', 'admins'], title: 't', body: 'b', dedupeKey: 'e2e-armory' }),
    );
    expect(again).toBe(0);
    expect(ours(await recipientsOf('MESAKEM_NOT_FINISHED', 'e2e-armory'))).toEqual(['admin', 'armory', 'both']);
  });
});

describe('the bell', () => {
  it('lists only the caller’s own, unread first counted, and marks one read', async () => {
    const mine = (await http('get', '/notifications', jars.armory).expect(200)).body as { items: { id: string; type: string; readAt: string | null }[]; unread: number };
    const item = mine.items.find((i) => i.type === 'MESAKEM_NOT_FINISHED');
    expect(item?.readAt).toBeNull();
    expect(mine.items.some((i) => i.type === 'QM_COUNT_MISSING')).toBe(false);

    await http('post', `/notifications/${item?.id}/read`, jars.armory).expect(204);
    const after = (await http('get', '/notifications', jars.armory).expect(200)).body as { unread: number };
    expect(after.unread).toBe(mine.unread - 1);
    // Someone else's notification is not theirs to mark.
    const adminItem = ((await http('get', '/notifications', jars.admin).expect(200)).body as { items: { id: string }[] }).items[0];
    await http('post', `/notifications/${adminItem?.id}/read`, jars.armory).expect(404);
  });

  it('marks everything read at once', async () => {
    await http('post', '/notifications/read-all', jars.admin).expect(204);
    expect(((await http('get', '/notifications', jars.admin).expect(200)).body as { unread: number }).unread).toBe(0);
  });

  it('shows a deadline met late as טופל, for everyone who got it', async () => {
    await asHome(() => notifications.resolve('MESAKEM_NOT_FINISHED', 'e2e-armory'));
    const rows = await asHome(() => prisma.notification.findMany({ where: { dedupeKey: 'e2e-armory' } }));
    expect(rows.every((r) => r.resolvedAt !== null)).toBe(true);
  });
});
