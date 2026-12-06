/**
 * Which logistics world a `logistics` user may work in. The flags default to the armory alone, so existing users
 * lose and gain nothing; an armory route is refused to a user who was not given the armory, admin always passes,
 * and an account with neither world is refused at creation instead of becoming a dead login.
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

const PASSWORD = 'e2e-domain-password-123';
const ADMIN = 'e2e_dom_admin';
const BOTH = 'e2e_dom_both';
const ARMORY_ONLY = 'e2e_dom_armory';
const QM_ONLY = 'e2e_dom_qm';
const CREATED = 'e2e_dom_created';

let app: INestApplication;
let prisma: PrismaService;
const jars: Record<string, string> = {};

const call = (method: 'get' | 'post' | 'patch', url: string, who: string) =>
  request(app.getHttpServer())[method](`/api${url}`).set('Cookie', jars[who] as string);

async function cleanup(): Promise<void> {
  await prisma.user.deleteMany({ where: { username: { startsWith: 'e2e_dom_' } } });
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

  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const make = async (username: string, data: { role: 'admin' | 'logistics'; armoryAccess?: boolean; quartermasterAccess?: boolean; isSuperAdmin?: boolean }) => {
    await prisma.user.create({ data: { username, displayName: username, passwordHash, ...data } });
    const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password: PASSWORD }).expect(200);
    jars[username] = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  };
  await make(ADMIN, { role: 'admin', isSuperAdmin: true });
  await make(BOTH, { role: 'logistics', quartermasterAccess: true });
  await make(ARMORY_ONLY, { role: 'logistics' });
  await make(QM_ONLY, { role: 'logistics', armoryAccess: false, quartermasterAccess: true });
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('armory routes', () => {
  it.each([
    [ADMIN, 200],
    [BOTH, 200],
    [ARMORY_ONLY, 200],
    [QM_ONLY, 403],
  ])('GET /items as %s -> %i', async (who, status) => {
    await call('get', '/items', who).expect(status);
  });

  it('are refused to a quartermaster-only user across the armory controllers, not just items', async () => {
    for (const url of [
      '/signatures',
      '/counts/recent',
      '/issue-forms',
      '/service-periods',
      '/service-periods/active',
      '/issue-bundle',
      '/movements',
    ]) {
      const res = await call('get', url, QM_ONLY);
      expect(res.status, url).toBe(403);
    }
  });

  it('leave the shared screens alone: soldiers stay readable by a quartermaster-only user', async () => {
    await call('get', '/soldiers', QM_ONLY).expect(200);
  });

  it('show a quartermaster-only user the people but nothing of what they hold in the armory', async () => {
    const list = await call('get', '/soldiers?holding=with&take=20', QM_ONLY).expect(200);
    const rows = list.body.rows as { id: string; openSignatureCount: number }[];
    // The armory-holding filter is ignored for him, so the list is the roster and not "who holds armory equipment".
    const roster = await call('get', '/soldiers?take=20', QM_ONLY).expect(200);
    expect(list.body.total).toBe(roster.body.total);
    for (const r of rows) {
      expect(r.openSignatureCount).toBe(0);
      // Enlistment is the battalion's, not the armory's: he sees it.
      expect(r).toHaveProperty('isEnlisted');
    }
    const [first] = rows;
    if (first) {
      const one = await call('get', `/soldiers/${first.id}`, QM_ONLY).expect(200);
      expect(one.body.signatures).toEqual([]);
    }
  });

  it('let a quartermaster-only user change one soldier\'s enlistment, but not enlist everyone', async () => {
    const [first] = (await call('get', '/soldiers?take=1', QM_ONLY).expect(200)).body.rows as { id: string }[];
    if (first) {
      // 200, or 400 when the battalion has no active service period: never the domain/role refusal.
      const res = await call('patch', `/soldiers/${first.id}/enlistment`, QM_ONLY).send({ enlisted: true });
      expect([200, 400]).toContain(res.status);
    }
    await call('post', '/soldiers/enlist-all', QM_ONLY).expect(403);
  });

  it('still shows the armory user his own soldiers\' holdings', async () => {
    // A fresh database may have no soldiers, so this checks the shape of whatever rows there are.
    const res = await call('get', '/soldiers?take=5', ARMORY_ONLY).expect(200);
    for (const row of res.body.rows as object[]) expect(row).toHaveProperty('openSignatureCount');
  });
});

describe('users', () => {
  it('a new user defaults to the armory alone', async () => {
    const res = await call('post', '/users', ADMIN).send({ username: CREATED, displayName: 'חדש', role: 'logistics' }).expect(201);
    expect(res.body).toMatchObject({ armoryAccess: true, quartermasterAccess: false });
  });

  it('flags can be set on create and changed later, and show in the list', async () => {
    const created = await prisma.user.findUniqueOrThrow({ where: { username: CREATED } });
    const res = await call('patch', `/users/${created.id}`, ADMIN).send({ quartermasterAccess: true }).expect(200);
    expect(res.body).toMatchObject({ armoryAccess: true, quartermasterAccess: true });
    const list = await call('get', '/users', ADMIN).expect(200);
    const row = (list.body as { username: string; quartermasterAccess: boolean }[]).find((u) => u.username === CREATED);
    expect(row?.quartermasterAccess).toBe(true);
  });

  it('refuses a logistics account with neither world, on create and on update', async () => {
    await call('post', '/users', ADMIN)
      .send({ username: 'e2e_dom_none', displayName: 'ללא', role: 'logistics', armoryAccess: false, quartermasterAccess: false })
      .expect(400);
    const created = await prisma.user.findUniqueOrThrow({ where: { username: CREATED } });
    await call('patch', `/users/${created.id}`, ADMIN).send({ armoryAccess: false, quartermasterAccess: false }).expect(400);
  });

  it('a change applies to the next request without signing in again', async () => {
    const qm = await prisma.user.findUniqueOrThrow({ where: { username: QM_ONLY } });
    await call('get', '/items', QM_ONLY).expect(403);
    await call('patch', `/users/${qm.id}`, ADMIN).send({ armoryAccess: true }).expect(200);
    await call('get', '/items', QM_ONLY).expect(200);
  });
});
