/**
 * The two places אפסנאות reaches into the armory. A soldier may hand back a weapon or part of his equipment, but may not
 * be left clear in the armory while אפסנאות still has equipment on his name; the armory is told he is not clear without
 * being told what he holds; and with the module off the armory behaves exactly as it did. One battalion of its own.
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

const B = '00000000-0000-4000-8000-0000000c0f01';
const PASSWORD = 'e2e-qh-password-123';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const NAMES = { admin: 'e2e_qh_admin', armory: 'e2e_qh_armory', qm: 'e2e_qh_qm' } as const;

let app: INestApplication;
let prisma: PrismaService;
const jars: Record<string, string> = {};
const s = { clear: '', held: '', two: '', stored: '' };
const armoryItem = { strap: '', mag: '' };
let qmVest = '';

type Who = keyof typeof NAMES;
const as = (who: Who) => ({
  get: (url: string) => request(app.getHttpServer()).get(`/api${url}`).set('Cookie', jars[who] as string),
  post: (url: string) => request(app.getHttpServer()).post(`/api${url}`).set('Cookie', jars[who] as string),
});
const issue = (soldierId: string, itemId: string, quantity = 1) => as('armory').post('/signatures/issue').send({ soldierId, itemId, quantity }).expect(201);
const openSigs = async (soldierId: string) => (await ownerQuery<{ id: string; quantity: number }>(`SELECT id, quantity FROM signatures WHERE soldier_id = $1 AND returned_at IS NULL ORDER BY id`, [soldierId]));
const giveQm = (soldierId: string) =>
  as('qm').post('/quartermaster/forms').send({ soldierId, signatureImage: PNG, lines: [{ itemId: qmVest, quantity: 1 }] }).expect(201);
const setModule = (on: boolean) =>
  ownerExec(`INSERT INTO app_settings (battalion_id, key, value, updated_at) VALUES ('${B}', 'module.quartermaster', '${on}', now()) ON CONFLICT (battalion_id, key) DO UPDATE SET value = EXCLUDED.value`);

async function cleanup(): Promise<void> {
  await ownerExecUnguarded(
    `DELETE FROM qm_movements WHERE battalion_id = '${B}';
     DELETE FROM qm_form_lines WHERE battalion_id = '${B}';
     DELETE FROM qm_forms WHERE battalion_id = '${B}';
     DELETE FROM movements WHERE battalion_id = '${B}';
     DELETE FROM ifsun_records WHERE battalion_id = '${B}';
     DELETE FROM signatures WHERE battalion_id = '${B}'`,
  );
  for (const t of ['notifications', 'qm_holdings', 'qm_form_counters', 'qm_items', 'item_instances', 'items', 'soldier_enlistments', 'service_periods', 'soldiers', 'app_settings', 'security_events']) {
    await ownerExec(`DELETE FROM ${t} WHERE battalion_id = '${B}'`);
  }
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_qh_%'`);
  await ownerExec(`DELETE FROM companies WHERE battalion_id = '${B}'`);
  await ownerExec(`DELETE FROM battalions WHERE id = '${B}'`);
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

  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E קישור', 'E2E-QH')`);
  await ownerExec(`INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES (gen_random_uuid()::text, '${B}', 'A', 'פלוגה א', 1)`);
  await setModule(true);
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
  let n = 0;
  const person = (firstName: string) => runAsBattalion(B, () => prisma.soldier.create({ data: { firstName, lastName: 'E2E-קישור', company: 'A', personalNumber: `55${++n}` } })).then((x) => x.id);
  s.clear = await person('נקי');
  s.held = await person('מחזיק');
  s.two = await person('שניים');
  s.stored = await person('מאופסן');
  await enlistEveryone(prisma, B);
  const item = (name: string, ifsunAllowed = false) =>
    runAsBattalion(B, () => prisma.item.create({ data: { name, category: 'ACCESSORY', isSerialized: false, authorizedQty: 50, ifsunAllowed } })).then((i) => i.id);
  armoryItem.strap = await item('E2E רצועה');
  armoryItem.mag = await item('E2E מחסנית', true);
  qmVest = (await runAsBattalion(B, () => prisma.qmItem.create({ data: { name: 'E2E ווסט', stockQty: 20 } }))).id;
  await ownerExec(`INSERT INTO qm_movements (id, battalion_id, item_id, item_name_snapshot, kind, quantity, actor_user_id, actor_name_snapshot) SELECT gen_random_uuid()::text, '${B}', '${qmVest}', 'E2E ווסט', 'OPENING', 20, id, 'x' FROM users WHERE username = '${NAMES.admin}'`);

  await issue(s.clear, armoryItem.strap);
  await issue(s.held, armoryItem.strap);
  await issue(s.two, armoryItem.strap);
  await issue(s.two, armoryItem.mag, 3);
  await issue(s.stored, armoryItem.mag, 2);
  await giveQm(s.held);
  await giveQm(s.two);
  await giveQm(s.stored);
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('the warning', () => {
  it('tells the armory, on the חתימות list, how many kinds a soldier still holds in אפסנאות, and nothing about what', async () => {
    const res = await as('armory').get('/signatures/holders').expect(200);
    const rows = res.body.rows as { id: string; qmKinds: number }[];
    expect(rows.find((r) => r.id === s.held)?.qmKinds).toBe(1);
    expect(rows.find((r) => r.id === s.clear)?.qmKinds).toBe(0);
    expect(JSON.stringify(res.body)).not.toContain('E2E ווסט');
  });
});

describe('the last thing out', () => {
  it('lets a soldier with nothing in אפסנאות be returned completely, as ever', async () => {
    const [sig] = await openSigs(s.clear);
    await as('armory').post(`/signatures/${sig?.id}/return`).send({}).expect(201);
    expect(await openSigs(s.clear)).toHaveLength(0);
  });

  it('holds back the return that would leave a soldier clear while אפסנאות has equipment on his name', async () => {
    const [sig] = await openSigs(s.held);
    const res = await as('armory').post(`/signatures/${sig?.id}/return`).send({}).expect(409);
    expect(res.body).toMatchObject({ code: 'QM_OPEN_EQUIPMENT', kinds: 1 });
    expect(res.body.message).toContain('אפסנאות');
    expect(await openSigs(s.held)).toHaveLength(1);
  });

  it('lets him hand back part of his armory equipment, and one item while another stays', async () => {
    const sigs = await openSigs(s.two);
    expect(sigs.length).toBe(2);
    const mag = sigs.find((x) => x.quantity === 3);
    await as('armory').post(`/signatures/${mag?.id}/return`).send({ quantity: 1 }).expect(201);
    const strap = sigs.find((x) => x.quantity === 1);
    await as('armory').post(`/signatures/${strap?.id}/return`).send({}).expect(201);
    expect(await openSigs(s.two)).toHaveLength(1);
  });

  it('holds back the final item of that soldier too, even after the earlier ones went', async () => {
    const [sig] = await openSigs(s.two);
    await as('armory').post(`/signatures/${sig?.id}/return`).send({}).expect(409);
  });

  it('holds back an אפסון credit that would leave him clear, with the same message', async () => {
    const [sig] = await openSigs(s.stored);
    await as('armory').post('/ifsun').send({ signatureId: sig?.id, signatureImage: PNG }).expect(201);
    const [record] = await ownerQuery<{ id: string }>(`SELECT id FROM ifsun_records WHERE signature_id = $1`, [sig?.id]);
    expect(record).toBeDefined();
    const res = await as('armory').post(`/ifsun/${record?.id}/credit`).send({}).expect(409);
    expect(res.body.code).toBe('QM_OPEN_EQUIPMENT');
    // Nothing moved: the item is still stored and still his.
    expect(await openSigs(s.stored)).toHaveLength(1);
  });
});

describe('the override', () => {
  it('is for admin only: an armory user who sends a reason is refused', async () => {
    const [sig] = await openSigs(s.held);
    await as('armory').post(`/signatures/${sig?.id}/return`).send({ qmOverrideReason: 'שוחרר' }).expect(403);
    expect(await openSigs(s.held)).toHaveLength(1);
  });

  it('needs a reason of some substance', async () => {
    const [sig] = await openSigs(s.held);
    await as('admin').post(`/signatures/${sig?.id}/return`).send({ qmOverrideReason: 'x' }).expect(400);
  });

  it('lets an admin return it with a reason, which lands in the movement and the security log', async () => {
    const [sig] = await openSigs(s.held);
    await as('admin').post(`/signatures/${sig?.id}/return`).send({ qmOverrideReason: 'שוחרר מהשירות, הציוד אבד' }).expect(201);
    expect(await openSigs(s.held)).toHaveLength(0);
    const [move] = await ownerQuery<{ notes: string | null }>(`SELECT notes FROM movements WHERE signature_id = $1 ORDER BY occurred_at DESC LIMIT 1`, [sig?.id]);
    expect(move?.notes).toContain('עקיפת חסימת אפסנאות');
    expect(move?.notes).toContain('שוחרר מהשירות');
    const events = await ownerQuery<{ type: string; detail: string }>(`SELECT type, detail FROM security_events WHERE battalion_id = '${B}' AND type = 'QM_RETURN_OVERRIDE'`);
    expect(events).toHaveLength(1);
    expect(events[0]?.detail).toContain('שוחרר מהשירות');
    // אפסנאות is told the soldier left with its equipment; the admin who let him go already knows.
    const told = await ownerQuery<{ username: string; body: string }>(
      `SELECT u.username, n.body FROM notifications n JOIN users u ON u.id = n.user_id WHERE n.battalion_id = '${B}' AND n.type = 'QM_RETURN_OVERRIDE'`,
    );
    expect(told.map((t) => t.username)).toEqual([NAMES.qm]);
    expect(told[0]?.body).toContain('מחזיק');
  });

  it('is not recorded when nothing was holding the return back', async () => {
    const before = await ownerQuery<{ n: string }>(`SELECT count(*)::text AS n FROM security_events WHERE battalion_id = '${B}' AND type = 'QM_RETURN_OVERRIDE'`);
    const fresh = await runAsBattalion(B, () => prisma.soldier.create({ data: { firstName: 'חופשי', lastName: 'E2E-קישור', company: 'A', personalNumber: '5599' } }));
    await issue(fresh.id, armoryItem.strap);
    const [sig] = await openSigs(fresh.id);
    await as('admin').post(`/signatures/${sig?.id}/return`).send({ qmOverrideReason: 'לא נחוץ' }).expect(201);
    const after = await ownerQuery<{ n: string }>(`SELECT count(*)::text AS n FROM security_events WHERE battalion_id = '${B}' AND type = 'QM_RETURN_OVERRIDE'`);
    expect(after[0]?.n).toBe(before[0]?.n);
    const told = await ownerQuery<{ n: string }>(`SELECT count(*)::text AS n FROM notifications WHERE battalion_id = '${B}' AND type = 'QM_RETURN_OVERRIDE'`);
    expect(told[0]?.n).toBe('1');
  });
});

describe('with אפסנאות off', () => {
  it('the armory behaves exactly as before: no warning figure and no hold-back', async () => {
    await setModule(false);
    const rows = (await as('armory').get('/signatures/holders').expect(200)).body.rows as { id: string; qmKinds: number }[];
    expect(rows.every((r) => r.qmKinds === 0)).toBe(true);
    const [sig] = await openSigs(s.two);
    await as('armory').post(`/signatures/${sig?.id}/return`).send({}).expect(201);
    expect(await openSigs(s.two)).toHaveLength(0);
    await setModule(true);
  });
});
