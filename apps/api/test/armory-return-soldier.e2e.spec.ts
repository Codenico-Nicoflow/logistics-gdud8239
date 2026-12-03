/**
 * זכה את כל הציוד of one soldier (admin and logistics) and of a picked set (admin only): same return per signature,
 * the אפסנאות hold-back still applies to logistics, nothing outside the picked soldiers is touched. Own battalion.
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
import { enlistEveryone } from './enlist';
import { ownerExec, ownerExecUnguarded, ownerQuery } from './owner';

const B = '00000000-0000-4000-8000-0000000c0f31';
const OTHER = '00000000-0000-4000-8000-0000000c0f32';
const PASSWORD = 'e2e-rs-password-123';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const NAMES = { admin: 'e2e_rs_admin', armory: 'e2e_rs_armory', qm: 'e2e_rs_qm' } as const;

let app: INestApplication;
let prisma: PrismaService;
const jars: Record<string, string> = {};
const soldier = { plain: '', withQm: '', other: '' };
let strap = '';
let otherStrap = '';
let qmVest = '';

type Who = keyof typeof NAMES;
const as = (who: Who) => ({
  get: (url: string) => request(app.getHttpServer()).get(`/api${url}`).set('Cookie', jars[who] as string),
  post: (url: string) => request(app.getHttpServer()).post(`/api${url}`).set('Cookie', jars[who] as string),
});
const open = async (battalion: string) =>
  (await ownerQuery<{ n: string }>(`SELECT count(*)::text AS n FROM signatures WHERE battalion_id = '${battalion}' AND returned_at IS NULL`))[0]?.n;

async function cleanup(): Promise<void> {
  const ids = `'${B}','${OTHER}'`;
  await ownerExecUnguarded(
    `DELETE FROM qm_movements WHERE battalion_id IN (${ids});
     DELETE FROM qm_form_lines WHERE battalion_id IN (${ids});
     DELETE FROM qm_forms WHERE battalion_id IN (${ids});
     DELETE FROM movements WHERE battalion_id IN (${ids});
     DELETE FROM ifsun_records WHERE battalion_id IN (${ids});
     DELETE FROM signatures WHERE battalion_id IN (${ids})`,
  );
  for (const t of ['qm_holdings', 'qm_form_counters', 'qm_items', 'item_instances', 'items', 'soldier_enlistments', 'service_periods', 'soldiers', 'app_settings', 'security_events']) {
    await ownerExec(`DELETE FROM ${t} WHERE battalion_id IN (${ids})`);
  }
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_rs_%'`);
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

  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E זיכוי', 'E2E-RS'), ('${OTHER}', 'E2E אחר', 'E2E-RT')`);
  for (const b of [B, OTHER]) await ownerExec(`INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES (gen_random_uuid()::text, '${b}', 'A', 'פלוגה א', 1)`);
  await ownerExec(`INSERT INTO app_settings (battalion_id, key, value, updated_at) VALUES ('${B}', 'module.quartermaster', 'true', now())`);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const user = (username: string, data: { role: 'admin' | 'logistics'; armoryAccess?: boolean; quartermasterAccess?: boolean }) =>
    runAsBattalion(B, () => prisma.user.create({ data: { username, displayName: username, passwordHash, battalionId: B, ...data } }));
  await user(NAMES.admin, { role: 'admin' });
  await user(NAMES.armory, { role: 'logistics' });
  await user(NAMES.qm, { role: 'logistics', armoryAccess: false, quartermasterAccess: true });
  for (const [key, username] of Object.entries(NAMES)) {
    const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password: PASSWORD }).expect(200);
    jars[key] = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  }
  const person = (battalion: string, firstName: string, n: number) =>
    runAsBattalion(battalion, () => prisma.soldier.create({ data: { firstName, lastName: 'E2E-זיכוי', company: 'A', personalNumber: `77${n}` } })).then((x) => x.id);
  soldier.plain = await person(B, 'רגיל', 1);
  soldier.withQm = await person(B, 'עםאפסנאות', 2);
  soldier.other = await person(OTHER, 'אחר', 3);
  await enlistEveryone(prisma, B);
  const item = (battalion: string, name: string) =>
    runAsBattalion(battalion, () => prisma.item.create({ data: { name, category: 'ACCESSORY', isSerialized: false, authorizedQty: 50 } })).then((i) => i.id);
  strap = await item(B, 'E2E רצועה');
  otherStrap = await item(OTHER, 'E2E רצועה');
  qmVest = (await runAsBattalion(B, () => prisma.qmItem.create({ data: { name: 'E2E ווסט', stockQty: 20 } }))).id;
  await ownerExec(`INSERT INTO qm_movements (id, battalion_id, item_id, item_name_snapshot, kind, quantity, actor_user_id, actor_name_snapshot) SELECT gen_random_uuid()::text, '${B}', '${qmVest}', 'E2E ווסט', 'OPENING', 20, id, 'x' FROM users WHERE username = '${NAMES.admin}'`);

  await as('armory').post('/signatures/issue').send({ soldierId: soldier.plain, itemId: strap, quantity: 2 }).expect(201);
  await as('armory').post('/signatures/issue').send({ soldierId: soldier.withQm, itemId: strap, quantity: 1 }).expect(201);
  await as('qm').post('/quartermaster/forms').send({ soldierId: soldier.withQm, signatureImage: PNG, lines: [{ itemId: qmVest, quantity: 1 }] }).expect(201);
  // Another battalion's open signature, written straight in: it must survive.
  await ownerExec(
    `INSERT INTO signatures (id, battalion_id, soldier_id, item_id, quantity, signed_at, signed_by_user_id)
     SELECT gen_random_uuid()::text, '${OTHER}', '${soldier.other}', '${otherStrap}', 1, now(), id FROM users WHERE username = '${NAMES.admin}'`,
  );
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('one soldier', () => {
  it('lets logistics credit everything a soldier holds, in one go', async () => {
    const res = await as('armory').post(`/signatures/soldier/${soldier.plain}/return-all`).send({}).expect(201);
    expect(res.body).toEqual({ signatures: 1 });
    expect(await open(B)).toBe('1');
    const moves = await ownerQuery<{ quantity: number }>(`SELECT quantity FROM movements WHERE battalion_id = '${B}' AND action = 'זיכוי'`);
    expect(moves.map((m) => m.quantity)).toEqual([2]);
  });

  it('keeps אפסנאות users out, and an unknown soldier is a 404', async () => {
    await as('qm').post(`/signatures/soldier/${soldier.withQm}/return-all`).send({}).expect(403);
    await as('armory').post(`/signatures/soldier/00000000-0000-4000-8000-000000000999/return-all`).send({}).expect(404);
  });

  it('holds back a soldier who still has אפסנאות equipment, for logistics, and changes nothing', async () => {
    const res = await as('armory').post(`/signatures/soldier/${soldier.withQm}/return-all`).send({}).expect(409);
    expect(res.body.code).toBe('QM_OPEN_EQUIPMENT');
    expect(await open(B)).toBe('1');
    await as('armory').post(`/signatures/soldier/${soldier.withQm}/return-all`).send({ qmOverrideReason: 'ביקשתי' }).expect(403);
  });

  it('lets an admin override that with a reason', async () => {
    const res = await as('admin').post(`/signatures/soldier/${soldier.withQm}/return-all`).send({ qmOverrideReason: 'סיום שירות' }).expect(201);
    expect(res.body).toEqual({ signatures: 1 });
    expect(await open(B)).toBe('0');
  });
});

describe('picked soldiers', () => {
  it('is for admin alone, and needs a reason and at least one soldier', async () => {
    await as('armory').post('/signatures/return-soldiers').send({ soldierIds: [soldier.plain], reason: 'סוף' }).expect(403);
    await as('admin').post('/signatures/return-soldiers').send({ soldierIds: [soldier.plain] }).expect(400);
    await as('admin').post('/signatures/return-soldiers').send({ soldierIds: [], reason: 'סוף' }).expect(400);
  });

  it('credits only the picked soldiers', async () => {
    await as('armory').post('/signatures/issue').send({ soldierId: soldier.plain, itemId: strap, quantity: 1 }).expect(201);
    await as('armory').post('/signatures/issue').send({ soldierId: soldier.withQm, itemId: strap, quantity: 1 }).expect(201);
    const res = await as('admin').post('/signatures/return-soldiers').send({ soldierIds: [soldier.plain], reason: 'סוף' }).expect(201);
    expect(res.body).toEqual({ signatures: 1, soldiers: 1 });
    expect(await open(B)).toBe('1');
    expect(await open(OTHER)).toBe('1');
  });
});
