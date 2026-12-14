/**
 * חייל את כולם: the admin marks every active soldier מחויל for the active תקופת שרות at once. Admin only; a logistics
 * user may still enlist one soldier at a time (the per-soldier route), not in bulk. Own battalion, so nothing else is touched.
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
import { ownerExec, ownerQuery } from './owner';

const B = '00000000-0000-4000-8000-0000000c0f41';
const OTHER = '00000000-0000-4000-8000-0000000c0f42';
const PASSWORD = 'e2e-ea-password-123';
const NAMES = { admin: 'e2e_ea_admin', armory: 'e2e_ea_armory' } as const;
type Who = keyof typeof NAMES;

let app: INestApplication;
let prisma: PrismaService;
const jars: Record<string, string> = {};
const soldier = { a: '', b: '', gone: '', other: '' };
const as = (who: Who) => ({
  get: (url: string) => request(app.getHttpServer()).get(`/api${url}`).set('Cookie', jars[who] as string),
  post: (url: string) => request(app.getHttpServer()).post(`/api${url}`).set('Cookie', jars[who] as string),
  patch: (url: string) => request(app.getHttpServer()).patch(`/api${url}`).set('Cookie', jars[who] as string),
});
const enlisted = async (battalion: string) =>
  (await ownerQuery<{ n: string }>(`SELECT count(*)::text AS n FROM soldier_enlistments WHERE battalion_id = '${battalion}'`))[0]?.n;

async function cleanup(): Promise<void> {
  const ids = `'${B}','${OTHER}'`;
  for (const t of ['soldier_enlistments', 'service_periods', 'soldiers', 'app_settings', 'security_events']) {
    await ownerExec(`DELETE FROM ${t} WHERE battalion_id IN (${ids})`);
  }
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_ea_%'`);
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

  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E חיול', 'E2E-EA'), ('${OTHER}', 'E2E אחר', 'E2E-EB')`);
  for (const b of [B, OTHER]) await ownerExec(`INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES (gen_random_uuid()::text, '${b}', 'A', 'פלוגה א', 1)`);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  await runAsBattalion(B, () => prisma.user.create({ data: { username: NAMES.admin, displayName: 'a', passwordHash, battalionId: B, role: 'admin' } }));
  await runAsBattalion(B, () => prisma.user.create({ data: { username: NAMES.armory, displayName: 'l', passwordHash, battalionId: B, role: 'logistics' } }));
  for (const [key, username] of Object.entries(NAMES)) {
    const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password: PASSWORD }).expect(200);
    jars[key] = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  }
  const person = (battalion: string, firstName: string, n: number, isActive = true) =>
    runAsBattalion(battalion, () => prisma.soldier.create({ data: { firstName, lastName: 'E2E-חיול', company: 'A', personalNumber: `88${n}`, isActive } })).then((x) => x.id);
  soldier.a = await person(B, 'א', 1);
  soldier.b = await person(B, 'ב', 2);
  soldier.gone = await person(B, 'שחרר', 3, false);
  soldier.other = await person(OTHER, 'אחר', 4);
  // A planned-ahead period that is ACTIVE but not running yet, created first: enlisting must still land on the running one.
  await runAsBattalion(B, () => prisma.servicePeriod.create({ data: { name: 'E2E עתידית', startsAt: new Date(Date.now() + 30 * 86_400_000), endsAt: new Date(Date.now() + 40 * 86_400_000), status: 'ACTIVE' } }));
  await runAsBattalion(B, () => prisma.servicePeriod.create({ data: { name: 'E2E תעסוקה', startsAt: new Date(), endsAt: new Date(Date.now() + 86_400_000), status: 'ACTIVE' } }));
  await runAsBattalion(OTHER, () => prisma.servicePeriod.create({ data: { name: 'E2E אחר', startsAt: new Date(), endsAt: new Date(Date.now() + 86_400_000), status: 'ACTIVE' } }));
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('חייל את כולם', () => {
  it('is for admin alone', async () => {
    await as('armory').post('/soldiers/enlist-all').send({}).expect(403);
    await as('armory').get('/soldiers/enlist-all/preview').expect(403);
    expect(await enlisted(B)).toBe('0');
  });

  it('previews the size of it, active soldiers only', async () => {
    const res = await as('admin').get('/soldiers/enlist-all/preview').expect(200);
    expect(res.body).toEqual({ period: 'E2E תעסוקה', toEnlist: 2, alreadyEnlisted: 0 });
  });

  it('lets logistics enlist one soldier, and the rest are left for the bulk', async () => {
    await as('armory').patch(`/soldiers/${soldier.a}/enlistment`).send({ enlisted: true }).expect(200);
    expect((await as('admin').get('/soldiers/enlist-all/preview').expect(200)).body).toMatchObject({ toEnlist: 1, alreadyEnlisted: 1 });
  });

  it('enlists every active soldier of the battalion, once, and nobody elsewhere', async () => {
    const res = await as('admin').post('/soldiers/enlist-all').send({}).expect(201);
    expect(res.body).toEqual({ enlisted: 1 });
    expect(await enlisted(B)).toBe('2');
    expect(await enlisted(OTHER)).toBe('0');
    expect((await as('admin').post('/soldiers/enlist-all').send({}).expect(201)).body).toEqual({ enlisted: 0 });
    const list = await as('admin').get('/soldiers?take=10').expect(200);
    const byId = new Map<string, boolean | null>(list.body.rows.map((r: { id: string; isEnlisted: boolean | null }) => [r.id, r.isEnlisted]));
    expect(byId.get(soldier.a)).toBe(true);
    expect(byId.get(soldier.b)).toBe(true);
  });
});
