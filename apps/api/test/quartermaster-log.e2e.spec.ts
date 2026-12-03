/**
 * The אפסנאות movement report. Its own movements, filterable and paginated, flattened with the soldier and form behind a
 * signing; the armory's report never lists them and this one never lists the armory's. One battalion of its own.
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
import { ownerExec, ownerExecUnguarded } from './owner';

const B = '00000000-0000-4000-8000-0000000c1001';
const OTHER = '00000000-0000-4000-8000-0000000c1002';
const PASSWORD = 'e2e-ql-password-123';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const NAMES = { qm: 'e2e_ql_staff', armory: 'e2e_ql_armory', other: 'e2e_ql_other' } as const;

let app: INestApplication;
let prisma: PrismaService;
const jars: Record<string, string> = {};
const s = { a: '', b: '' };
const item = { vest: '', helmet: '' };

type Who = keyof typeof NAMES;
type Row = { id: string; kind: string; itemName: string; quantity: number; reason: string | null; performedBy: string; soldierName: string | null; company: string | null; formId: string | null; formNo: number | null };
const get = (url: string, who: Who = 'qm') => request(app.getHttpServer()).get(`/api/quartermaster${url}`).set('Cookie', jars[who] as string);
const log = async (query = ''): Promise<{ rows: Row[]; total: number }> => (await get(`/log${query}`).expect(200)).body;
const post = (url: string, body: object) => request(app.getHttpServer()).post(`/api/quartermaster${url}`).set('Cookie', jars.qm as string).send(body);

async function cleanup(): Promise<void> {
  const ids = `'${B}','${OTHER}'`;
  await ownerExecUnguarded(
    `DELETE FROM qm_movements WHERE battalion_id IN (${ids});
     DELETE FROM qm_form_lines WHERE battalion_id IN (${ids});
     DELETE FROM qm_forms WHERE battalion_id IN (${ids})`,
  );
  for (const t of ['qm_holdings', 'qm_form_counters', 'qm_items', 'soldier_enlistments', 'service_periods', 'soldiers', 'app_settings', 'security_events']) await ownerExec(`DELETE FROM ${t} WHERE battalion_id IN (${ids})`);
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_ql_%'`);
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

  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E יומן', 'E2E-QL'), ('${OTHER}', 'E2E אחר', 'E2E-QM2')`);
  await ownerExec(
    `INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES (gen_random_uuid()::text, '${B}', 'A', 'פלוגה א', 1), (gen_random_uuid()::text, '${B}', 'B', 'פלוגה ב', 2), (gen_random_uuid()::text, '${OTHER}', 'A', 'פלוגה א', 1)`,
  );
  await ownerExec(`INSERT INTO app_settings (battalion_id, key, value, updated_at) VALUES ('${B}', 'module.quartermaster', 'true', now()), ('${OTHER}', 'module.quartermaster', 'true', now())`);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const user = (battalionId: string, username: string, data: { role: 'admin' | 'logistics'; armoryAccess?: boolean; quartermasterAccess?: boolean }) =>
    runAsBattalion(battalionId, () => prisma.user.create({ data: { username, displayName: username, passwordHash, battalionId, ...data } }));
  await user(B, NAMES.qm, { role: 'logistics', armoryAccess: false, quartermasterAccess: true });
  await user(B, NAMES.armory, { role: 'logistics' });
  await user(OTHER, NAMES.other, { role: 'admin' });
  for (const [key, username] of Object.entries(NAMES)) {
    const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password: PASSWORD }).expect(200);
    jars[key] = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  }
  let n = 0;
  const person = (company: string, firstName: string) =>
    runAsBattalion(B, () => prisma.soldier.create({ data: { firstName, lastName: 'E2E-יומן', company, personalNumber: `44${++n}` } })).then((x) => x.id);
  s.a = await person('A', 'דנה');
  s.b = await person('B', 'בני');
  await enlistEveryone(prisma, B);
  const make = (name: string) => runAsBattalion(B, () => prisma.qmItem.create({ data: { name } })).then((i) => i.id);
  item.vest = await make('E2E ווסט');
  item.helmet = await make('E2E קסדה');
  await post(`/items/${item.vest}/intake`, { quantity: 20, note: 'הגיע מהמחסן' }).expect(201);
  await post(`/items/${item.helmet}/intake`, { quantity: 10 }).expect(201);
  await post(`/items/${item.vest}/write-off`, { quantity: 1, reason: 'אבד באימון' }).expect(201);
  await post('/forms', { soldierId: s.a, signatureImage: PNG, lines: [{ itemId: item.vest, quantity: 2 }] }).expect(201);
  await post('/forms', { soldierId: s.b, signatureImage: PNG, lines: [{ itemId: item.helmet, quantity: 3 }], receiptNo: '777' }).expect(201);
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('the report', () => {
  it('lists every movement newest first, with stock movements and signings together', async () => {
    const { rows, total } = await log();
    expect(total).toBe(5);
    expect(rows.map((r) => r.kind)).toEqual(['ISSUE', 'ISSUE', 'WRITE_OFF', 'INTAKE', 'INTAKE']);
  });

  it('flattens a signing with the soldier, company and form behind it, and a stock movement without', async () => {
    const { rows } = await log();
    const signing = rows.find((r) => r.soldierName === 'דנה E2E-יומן');
    expect(signing).toMatchObject({ kind: 'ISSUE', itemName: 'E2E ווסט', quantity: 2, company: 'A', formNo: 1 });
    expect(signing?.formId).toBeTruthy();
    const writeOff = rows.find((r) => r.kind === 'WRITE_OFF');
    expect(writeOff).toMatchObject({ reason: 'אבד באימון', soldierName: null, formId: null, performedBy: NAMES.qm });
  });

  it('filters by kind, item, soldier and company', async () => {
    expect((await log('?kind=INTAKE')).rows.map((r) => r.itemName).sort()).toEqual(['E2E ווסט', 'E2E קסדה']);
    expect((await log(`?itemId=${item.helmet}`)).total).toBe(2);
    expect((await log(`?soldierId=${s.b}`)).rows.map((r) => r.itemName)).toEqual(['E2E קסדה']);
    expect((await log('?company=A')).rows.map((r) => r.soldierName)).toEqual(['דנה E2E-יומן']);
    expect((await log('?company=B')).total).toBe(1);
  });

  it('searches the item, who did it, the reason, the soldier and the receipt number', async () => {
    expect((await log(`?q=${encodeURIComponent('אבד')}`)).rows.map((r) => r.kind)).toEqual(['WRITE_OFF']);
    expect((await log(`?q=${encodeURIComponent('בני')}`)).total).toBe(1);
    expect((await log('?q=777')).total).toBe(1);
    expect((await log(`?q=${encodeURIComponent('קסדה')}`)).total).toBe(2);
    expect((await log(`?q=${encodeURIComponent('אין כזה')}`)).total).toBe(0);
  });

  it('reads dates as whole Israeli days, so today includes everything done today', async () => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
    expect((await log(`?from=${today}&to=${today}`)).total).toBe(5);
    expect((await log('?from=2000-01-01&to=2000-01-02')).total).toBe(0);
    await get('/log?from=nonsense').expect(400);
  });

  it('pages, with the total unaffected', async () => {
    const page = await log('?take=2&skip=1');
    expect(page.rows).toHaveLength(2);
    expect(page.total).toBe(5);
    await get('/log?take=0').expect(400);
  });

  it('refuses an unknown kind, a malformed id, and a user who has only the armory', async () => {
    await get('/log?kind=NOPE').expect(400);
    await get('/log?itemId=nope').expect(400);
    await get('/log', 'armory').expect(403);
  });

  it('shows another battalion nothing of this one', async () => {
    expect(await get('/log', 'other').then((r) => r.body)).toEqual({ rows: [], total: 0 });
  });

  it('keeps the per-item history the catalog uses, unchanged', async () => {
    const history = (await get(`/movements?itemId=${item.vest}`).expect(200)).body as { kind: string }[];
    expect(history.map((m) => m.kind).sort()).toEqual(['INTAKE', 'ISSUE', 'WRITE_OFF']);
  });
});

describe('the armory’s own screens', () => {
  const armoryGets = ['/api/movements', '/api/reports/summary', '/api/reports/companies', '/api/ifsun', '/api/mesakem/sheet'];

  it('are closed to a user who works only in אפסנאות, route by route', async () => {
    for (const url of armoryGets) {
      const res = await request(app.getHttpServer()).get(url).set('Cookie', jars.qm as string);
      expect(res.status, url).toBe(403);
    }
  });

  it('stay open to a user who has the armory', async () => {
    for (const url of ['/api/movements', '/api/reports/companies', '/api/ifsun']) {
      const res = await request(app.getHttpServer()).get(url).set('Cookie', jars.armory as string);
      expect(res.status, url).toBe(200);
    }
  });
});
