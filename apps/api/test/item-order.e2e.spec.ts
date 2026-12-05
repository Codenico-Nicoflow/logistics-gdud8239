/**
 * The order items are listed in is set by the admin and is the same on every list: the catalog, מסכם, ספירת נשקיה.
 * Saving needs the whole list; a stale one is refused; a new item goes last; the other battalion is untouched.
 */
import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { runAsBattalion } from '../src/tenancy/tenant-context';
import { ownerExec, ownerExecUnguarded, ownerQuery } from './owner';

const B = '00000000-0000-4000-8000-0000000c0f61';
const OTHER = '00000000-0000-4000-8000-0000000c0f62';
const PASSWORD = 'e2e-io-password-123';
const NAMES = { admin: 'e2e_io_admin', armory: 'e2e_io_armory' } as const;
type Who = keyof typeof NAMES;

let app: INestApplication;
let prisma: PrismaService;
const jars: Record<string, string> = {};
const as = (who: Who) => ({
  get: (url: string) => request(app.getHttpServer()).get(`/api${url}`).set('Cookie', jars[who] as string),
  post: (url: string) => request(app.getHttpServer()).post(`/api${url}`).set('Cookie', jars[who] as string),
  put: (url: string) => request(app.getHttpServer()).put(`/api${url}`).set('Cookie', jars[who] as string),
});
const listed = async (who: Who, url: string): Promise<string[]> => {
  const res = await as(who).get(url).expect(200);
  return (res.body as { name: string }[]).map((i) => i.name);
};

async function cleanup(): Promise<void> {
  const ids = `'${B}','${OTHER}'`;
  await ownerExecUnguarded(`DELETE FROM movements WHERE battalion_id IN (${ids})`);
  for (const t of ['items', 'app_settings', 'security_events']) await ownerExec(`DELETE FROM ${t} WHERE battalion_id IN (${ids})`);
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_io_%'`);
  await ownerExec(`DELETE FROM companies WHERE battalion_id IN (${ids})`);
  await ownerExec(`DELETE FROM battalions WHERE id IN (${ids})`);
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.init();
  prisma = app.get(PrismaService);
  await cleanup();

  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E סדר', 'E2E-IO'), ('${OTHER}', 'E2E אחר', 'E2E-IP')`);
  for (const b of [B, OTHER]) await ownerExec(`INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES (gen_random_uuid()::text, '${b}', 'A', 'פלוגה א', 1)`);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  await runAsBattalion(B, () => prisma.user.create({ data: { username: NAMES.admin, displayName: 'מנהל', passwordHash, battalionId: B, role: 'admin' } }));
  await runAsBattalion(B, () => prisma.user.create({ data: { username: NAMES.armory, displayName: 'לוגיסטיקה', passwordHash, battalionId: B, role: 'logistics' } }));
  for (const [key, username] of Object.entries(NAMES)) {
    const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password: PASSWORD }).expect(200);
    jars[key] = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  }
  // Created in name order within one category, so the default order is א, ב, ג.
  await runAsBattalion(B, async () => {
    for (const [name, sortOrder] of [['איקס', 10], ['בית', 20], ['גימל', 30]] as const) {
      await prisma.item.create({ data: { name, category: 'WEAPON', isSerialized: false, sortOrder } });
    }
  });
  await runAsBattalion(OTHER, () => prisma.item.create({ data: { name: 'אחר', category: 'WEAPON', isSerialized: false, sortOrder: 10 } }));
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('item order', () => {
  it('lists in the saved order, on the catalog and on מסכם alike', async () => {
    expect(await listed('admin', '/items')).toEqual(['איקס', 'בית', 'גימל']);
    const all = (await as('admin').get('/items').expect(200)).body as { id: string; name: string }[];
    const id = (n: string): string => all.find((i) => i.name === n)?.id as string;

    await as('admin').put('/items/order').send({ ids: [id('גימל'), id('איקס'), id('בית')] }).expect(200);
    expect(await listed('admin', '/items')).toEqual(['גימל', 'איקס', 'בית']);
    const summary = (await as('admin').get('/reports/summary').expect(200)).body as { name?: string; itemName?: string }[];
    expect(summary.map((r) => r.name ?? r.itemName)).toEqual(['גימל', 'איקס', 'בית']);
  });

  it('is admin only', async () => {
    await as('armory').put('/items/order').send({ reset: true }).expect(403);
  });

  it('refuses a list that is not the whole list, and changes nothing', async () => {
    const all = (await as('admin').get('/items').expect(200)).body as { id: string }[];
    const before = await listed('admin', '/items');
    await as('admin').put('/items/order').send({ ids: all.slice(0, 2).map((i) => i.id) }).expect(409);
    await as('admin').put('/items/order').send({ ids: [...all.map((i) => i.id).slice(0, 2), 'not-an-item'] }).expect(409);
    await as('admin').put('/items/order').send({ ids: [all[0]?.id, all[0]?.id, all[1]?.id] }).expect(400);
    expect(await listed('admin', '/items')).toEqual(before);
  });

  it('puts a new item last', async () => {
    await as('admin').post('/items').send({ name: 'דלת', category: 'WEAPON', isSerialized: false, authorizedQty: 1 }).expect(201);
    expect((await listed('admin', '/items')).at(-1)).toBe('דלת');
  });

  it('resets to category then name', async () => {
    await as('admin').put('/items/order').send({ reset: true }).expect(200);
    expect(await listed('admin', '/items')).toEqual(['גימל', 'דלת', 'איקס', 'בית'].sort((a, b) => a.localeCompare(b, 'he')));
  });

  it('never touches the other battalion', async () => {
    const rows = await ownerQuery<{ sort_order: number }>(`SELECT sort_order FROM items WHERE battalion_id = '${OTHER}'`);
    expect(rows.map((r) => r.sort_order)).toEqual([10]);
  });
});
