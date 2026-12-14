/**
 * The מסכם and the ספירה. A count records what was found next to what the books said at that moment, derives the gap,
 * never moves the stock, and cannot be rewritten. One battalion of its own.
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

const B = '00000000-0000-4000-8000-0000000c0d01';
const OTHER = '00000000-0000-4000-8000-0000000c0d02';
const PASSWORD = 'e2e-qc-password-123';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const NAMES = { admin: 'e2e_qc_admin', qm: 'e2e_qc_staff', armory: 'e2e_qc_armory', other: 'e2e_qc_other' } as const;

let app: INestApplication;
let prisma: PrismaService;
const jars: Record<string, string> = {};
const soldier = { a: '', b: '' };
const item = { vest: '', helmet: '', idle: '', gone: '' };

type Who = keyof typeof NAMES;
const api = (method: 'get' | 'post' | 'patch', url: string, who: Who = 'qm') => request(app.getHttpServer())[method](`/api/quartermaster${url}`).set('Cookie', jars[who] as string);
const sign = (soldierId: string, lines: { itemId: string; quantity: number }[]) => api('post', '/forms').send({ soldierId, lines, signatureImage: PNG }).expect(201);
const count = (lines: { itemId: string; counted: number; note?: string }[], extra: object = {}) => api('post', '/counts').send({ lines, ...extra });

type Summary = {
  companies: { code: string }[];
  rows: { itemId: string; stockQty: number; heldQty: number; availableQty: number; byCompany: Record<string, number>; last: { counted: number; gap: number } | null }[];
};
const summary = async (who: Who = 'qm') => (await api('get', '/summary', who).expect(200)).body as Summary;

async function cleanup(): Promise<void> {
  const ids = `'${B}','${OTHER}'`;
  await ownerExecUnguarded(
    `DELETE FROM qm_count_lines WHERE battalion_id IN (${ids});
     DELETE FROM qm_counts WHERE battalion_id IN (${ids});
     DELETE FROM qm_movements WHERE battalion_id IN (${ids});
     DELETE FROM qm_form_lines WHERE battalion_id IN (${ids});
     DELETE FROM qm_forms WHERE battalion_id IN (${ids})`,
  );
  for (const t of ['notifications', 'qm_holdings', 'qm_form_counters', 'qm_items', 'soldier_enlistments', 'service_periods', 'soldiers', 'app_settings', 'security_events']) {
    await ownerExec(`DELETE FROM ${t} WHERE battalion_id IN (${ids})`);
  }
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_qc_%'`);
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

  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E ספירה', 'E2E-QC'), ('${OTHER}', 'E2E אחר', 'E2E-QD')`);
  await ownerExec(
    `INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES
       (gen_random_uuid()::text, '${B}', 'A', 'פלוגה א', 1), (gen_random_uuid()::text, '${B}', 'B', 'פלוגה ב', 2), (gen_random_uuid()::text, '${OTHER}', 'A', 'פלוגה א', 1)`,
  );
  await ownerExec(`INSERT INTO app_settings (battalion_id, key, value, updated_at) VALUES ('${B}', 'module.quartermaster', 'true', now()), ('${OTHER}', 'module.quartermaster', 'true', now())`);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const user = (battalionId: string, username: string, data: { role: 'admin' | 'logistics'; armoryAccess?: boolean; quartermasterAccess?: boolean }) =>
    runAsBattalion(battalionId, () => prisma.user.create({ data: { username, displayName: username, passwordHash, battalionId, ...data } }));
  await user(B, NAMES.admin, { role: 'admin' });
  await user(B, NAMES.qm, { role: 'logistics', armoryAccess: false, quartermasterAccess: true });
  await user(B, NAMES.armory, { role: 'logistics' });
  await user(OTHER, NAMES.other, { role: 'admin' });
  for (const [key, username] of Object.entries(NAMES)) {
    const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password: PASSWORD }).expect(200);
    jars[key] = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  }
  const person = (company: string, firstName: string, n: number) =>
    runAsBattalion(B, () => prisma.soldier.create({ data: { firstName, lastName: 'E2E-ספירה', company, personalNumber: `66${n}` } }));
  soldier.a = (await person('A', 'דנה', 1)).id;
  soldier.b = (await person('B', 'בני', 2)).id;
  await enlistEveryone(prisma, B);
  // Through the API, so מצבה comes from an opening movement the way it does in use.
  const make = async (name: string, openingQty: number, isActive = true) => {
    const id = (await api('post', '/items', 'admin').send({ name, openingQty }).expect(201)).body.id as string;
    if (!isActive) await api('patch', `/items/${id}`, 'admin').send({ isActive: false });
    return id;
  };
  item.vest = await make('E2E ווסט', 10);
  item.helmet = await make('E2E קסדה', 6);
  item.idle = await make('E2E ללא תנועה', 0);
  item.gone = await make('E2E כבוי', 0, false);
  await sign(soldier.a, [{ itemId: item.vest, quantity: 3 }, { itemId: item.helmet, quantity: 1 }]);
  await sign(soldier.b, [{ itemId: item.vest, quantity: 2 }]);
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('the summary', () => {
  it('lists each active item with מצבה, what each company holds, the total held and what is left on the shelf', async () => {
    const s = await summary();
    expect(s.companies.map((c) => c.code)).toEqual(['A', 'B']);
    const vest = s.rows.find((r) => r.itemId === item.vest);
    expect(vest).toMatchObject({ stockQty: 10, heldQty: 5, availableQty: 5, byCompany: { A: 3, B: 2 }, last: null });
    expect(s.rows.find((r) => r.itemId === item.helmet)).toMatchObject({ heldQty: 1, availableQty: 5, byCompany: { A: 1 } });
  });

  it('leaves out an item that is switched off with nothing left anywhere', async () => {
    const ids = (await summary()).rows.map((r) => r.itemId);
    expect(ids).toContain(item.idle);
    expect(ids).not.toContain(item.gone);
  });

  it('is refused to an armory-only user, and shows another battalion nothing of this one', async () => {
    await api('get', '/summary', 'armory').expect(403);
    expect((await summary('other')).rows).toEqual([]);
  });
});

describe('a count', () => {
  let first: string;

  it('derives the gap from what was found, what soldiers hold and what the books say, and records who counted', async () => {
    // Books: 10 owned, 5 held, so 5 should be on the shelf. 4 found: one missing.
    const res = await count([{ itemId: item.vest, counted: 4, note: 'ארגז פתוח' }, { itemId: item.helmet, counted: 7 }], { notes: 'בוקר' }).expect(201);
    first = res.body.id;
    expect(res.body).toMatchObject({ countedByName: NAMES.qm, notes: 'בוקר' });
    const vest = res.body.lines.find((l: { itemId: string }) => l.itemId === item.vest);
    expect(vest).toMatchObject({ counted: 4, stockSnapshot: 10, heldSnapshot: 5, gap: -1, note: 'ארגז פתוח' });
    expect(res.body.lines.find((l: { itemId: string }) => l.itemId === item.helmet)).toMatchObject({ gap: 2 });
  });

  it('tells the admins and the אפסנאות staff what is missing, not the person who counted, and not of a surplus', async () => {
    const told = await ownerQuery<{ username: string; title: string; body: string }>(
      `SELECT u.username, n.title, n.body FROM notifications n JOIN users u ON u.id = n.user_id WHERE n.battalion_id = '${B}' AND n.type = 'QM_COUNT_MISSING'`,
    );
    expect(told.map((t) => t.username)).toEqual([NAMES.admin]);
    expect(told[0]?.title).toContain('חסר פריט אחד');
    expect(told[0]?.body).toContain('1 × ');
    expect(told[0]?.body).not.toContain('2 × ');
  });

  it('does not move the stock: a gap is put right with a קליטה or a גריעה', async () => {
    const vest = (await summary()).rows.find((r) => r.itemId === item.vest);
    expect(vest?.stockQty).toBe(10);
    const moves = await ownerQuery<{ n: string }>(`SELECT count(*)::text AS n FROM qm_movements WHERE battalion_id = '${B}' AND kind::text IN ('INTAKE','WRITE_OFF')`);
    expect(moves[0]?.n).toBe('0');
  });

  it('shows the latest count beside each item in the summary', async () => {
    const vest = (await summary()).rows.find((r) => r.itemId === item.vest);
    expect(vest?.last).toMatchObject({ counted: 4, gap: -1 });
    expect((await summary()).rows.find((r) => r.itemId === item.idle)?.last).toBeNull();
  });

  it('keeps what the books said at the time, however the stock moves afterwards', async () => {
    await api('post', `/items/${item.vest}/intake`).send({ quantity: 5 }).expect(201);
    const old = (await api('get', `/counts/${first}`).expect(200)).body.lines.find((l: { itemId: string }) => l.itemId === item.vest);
    expect(old).toMatchObject({ stockSnapshot: 10, gap: -1 });
    const next = await count([{ itemId: item.vest, counted: 10 }]).expect(201);
    expect(next.body.lines[0]).toMatchObject({ stockSnapshot: 15, heldSnapshot: 5, gap: 0 });
    const told = await ownerQuery<{ n: string }>(`SELECT count(*)::text AS n FROM notifications WHERE battalion_id = '${B}' AND type = 'QM_COUNT_MISSING'`);
    expect(told[0]?.n).toBe('1');
  });

  it('may count part of the shelf', async () => {
    const res = await count([{ itemId: item.idle, counted: 0 }]).expect(201);
    expect(res.body.lines).toHaveLength(1);
  });

  it('refuses nothing counted, a repeated item, an unknown item, a negative or fractional quantity', async () => {
    await count([]).expect(400);
    await count([{ itemId: item.vest, counted: 1 }, { itemId: item.vest, counted: 2 }]).expect(400);
    await count([{ itemId: '00000000-0000-4000-8000-000000000999', counted: 1 }]).expect(404);
    await count([{ itemId: item.vest, counted: -1 }]).expect(400);
    await count([{ itemId: item.vest, counted: 1.5 }]).expect(400);
  });

  it('is refused to an armory-only user, and another battalion cannot count this one’s items', async () => {
    await request(app.getHttpServer()).post('/api/quartermaster/counts').set('Cookie', jars.armory as string).send({ lines: [{ itemId: item.vest, counted: 1 }] }).expect(403);
    await request(app.getHttpServer()).post('/api/quartermaster/counts').set('Cookie', jars.other as string).send({ lines: [{ itemId: item.vest, counted: 1 }] }).expect(404);
  });
});

describe('the history', () => {
  it('lists counts newest first with how many items were counted, how many had a gap, and the total gap', async () => {
    const list = (await api('get', '/counts').expect(200)).body as { total: number; rows: { id: string; countedAt: string; itemCount: number; gapCount: number; totalGap: number }[] };
    expect(list.total).toBeGreaterThanOrEqual(3);
    expect(new Date(list.rows[0]?.countedAt ?? 0).getTime()).toBeGreaterThanOrEqual(new Date(list.rows[1]?.countedAt ?? 0).getTime());
    const firstRow = list.rows[list.rows.length - 1];
    expect(firstRow).toMatchObject({ itemCount: 2, gapCount: 2, totalGap: 1 });
  });

  it('cannot be edited or deleted, and the gap cannot disagree with its own figures', async () => {
    const [line] = await ownerQuery<{ id: string; count_id: string }>(`SELECT id, count_id FROM qm_count_lines WHERE battalion_id = '${B}' LIMIT 1`);
    await expect(ownerExec(`UPDATE qm_count_lines SET counted = 99 WHERE id = '${line?.id}'`)).rejects.toThrow(/append-only/);
    await expect(ownerExec(`DELETE FROM qm_counts WHERE id = '${line?.count_id}'`)).rejects.toThrow(/append-only/);
    await expect(
      ownerExec(
        `INSERT INTO qm_count_lines (id, battalion_id, count_id, item_id, item_name_snapshot, stock_snapshot, held_snapshot, counted, gap)
         VALUES (gen_random_uuid()::text, '${B}', '${line?.count_id}', '${item.helmet}', 'x', 6, 1, 5, 999)`,
      ),
    ).rejects.toThrow(/gap_is_derived/);
  });

  it('keeps another battalion’s history out of sight', async () => {
    expect((await api('get', '/counts', 'other').expect(200)).body).toMatchObject({ total: 0, rows: [] });
  });
});
