/**
 * אפסנאות's signed forms. One battalion of its own, like the catalog spec. Proves that a form states the soldier's
 * whole list (issue, change and return are the same action), that holdings and the history agree with it, that stock
 * cannot be over-issued even under a race, that the evidence cannot be rewritten, and that the sheet prints.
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

const B = '00000000-0000-4000-8000-0000000c0b01';
const OTHER = '00000000-0000-4000-8000-0000000c0b02';
const PASSWORD = 'e2e-qf-password-123';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const NAMES = { admin: 'e2e_qf_admin', qm: 'e2e_qf_staff', armory: 'e2e_qf_armory', other: 'e2e_qf_other' } as const;

let app: INestApplication;
let prisma: PrismaService;
const jars: Record<string, string> = {};
const soldier: Record<'a' | 'b' | 'c' | 'x', string> = { a: '', b: '', c: '', x: '' };
const item: Record<'vest' | 'helmet' | 'last', string> = { vest: '', helmet: '', last: '' };

type Who = keyof typeof NAMES;
const api = (method: 'get' | 'post', url: string, who: Who) => request(app.getHttpServer())[method](`/api/quartermaster${url}`).set('Cookie', jars[who] as string);
const sign = (who: Who, soldierId: string, lines: { itemId: string; quantity: number; lineNotes?: string }[], extra: object = {}) =>
  api('post', '/forms', who).send({ soldierId, lines, signatureImage: PNG, ...extra });
const stateOf = async (soldierId: string, who: Who = 'qm') => (await api('get', `/soldiers/${soldierId}/state`, who).expect(200)).body;
const items = async (who: Who = 'qm') => (await api('get', '/items', who).expect(200)).body as { id: string; stockQty: number; heldQty: number; availableQty: number }[];

async function cleanup(): Promise<void> {
  const ids = `'${B}','${OTHER}'`;
  await ownerExecUnguarded(
    `DELETE FROM qm_movements WHERE battalion_id IN (${ids});
     DELETE FROM qm_form_lines WHERE battalion_id IN (${ids});
     DELETE FROM qm_forms WHERE battalion_id IN (${ids})`,
  );
  await ownerExec(`DELETE FROM qm_holdings WHERE battalion_id IN (${ids})`);
  await ownerExec(`DELETE FROM qm_form_counters WHERE battalion_id IN (${ids})`);
  await ownerExec(`DELETE FROM qm_items WHERE battalion_id IN (${ids})`);
  await ownerExec(`DELETE FROM soldier_enlistments WHERE battalion_id IN (${ids})`);
  await ownerExec(`DELETE FROM service_periods WHERE battalion_id IN (${ids})`);
  await ownerExec(`DELETE FROM soldiers WHERE battalion_id IN (${ids})`);
  await ownerExec(`DELETE FROM app_settings WHERE battalion_id IN (${ids})`);
  await ownerExec(`DELETE FROM security_events WHERE battalion_id IN (${ids})`);
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_qf_%'`);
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

  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E טפסים', 'E2E-QF'), ('${OTHER}', 'E2E אחר', 'E2E-QX')`);
  await ownerExec(`INSERT INTO companies (id, battalion_id, code, name) VALUES (gen_random_uuid()::text, '${B}', 'A', 'פלוגה א'), (gen_random_uuid()::text, '${OTHER}', 'A', 'פלוגה א')`);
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
  const person = (battalionId: string, firstName: string, receiptNo: string | null = null) =>
    runAsBattalion(battalionId, () => prisma.soldier.create({ data: { firstName, lastName: 'E2E-טפסים', company: 'A', personalNumber: `77${[...firstName].map((c) => c.charCodeAt(0) % 10).join('')}`, receiptNo } }));
  soldier.a = (await person(B, 'דנה', '4421')).id;
  soldier.b = (await person(B, 'רון')).id;
  soldier.c = (await person(B, 'גל')).id;
  soldier.x = (await person(OTHER, 'זר')).id;
  await enlistEveryone(prisma, B);

  const make = async (name: string, openingQty: number) => (await api('post', '/items', 'admin').send({ name, openingQty }).expect(201)).body.id as string;
  item.vest = await make('E2E ווסט', 10);
  item.helmet = await make('E2E קסדה', 10);
  item.last = await make('E2E אחרון', 1);
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('who may sign', () => {
  it('lets admin and a quartermaster logistics user, and refuses an armory-only one', async () => {
    await api('get', `/soldiers/${soldier.a}/state`, 'admin').expect(200);
    await api('get', `/soldiers/${soldier.a}/state`, 'qm').expect(200);
    await api('get', `/soldiers/${soldier.a}/state`, 'armory').expect(403);
    await sign('armory', soldier.a, [{ itemId: item.vest, quantity: 1 }]).expect(403);
  });

  it('keeps another battalion out: its soldier does not exist here', async () => {
    await api('get', `/soldiers/${soldier.x}/state`, 'qm').expect(404);
    await sign('qm', soldier.x, [{ itemId: item.vest, quantity: 1 }]).expect(404);
  });
});

describe('issue, change and return are one action', () => {
  let firstForm: string;

  it('issues a first form: kind ISSUE, numbered, defaulting the receipt to the soldier’s armory number', async () => {
    const res = await sign('qm', soldier.a, [
      { itemId: item.vest, quantity: 2 },
      { itemId: item.helmet, quantity: 1, lineNotes: 'נלקח על ידי הרס"פ' },
    ]).expect(201);
    firstForm = res.body.id;
    expect(res.body).toMatchObject({ kind: 'ISSUE', formNo: 1, receiptNo: '4421', supersedesFormId: null });
    expect(res.body.lines).toHaveLength(2);
    const state = await stateOf(soldier.a);
    expect(state.holdings.map((h: { itemName: string; quantity: number }) => [h.itemName, h.quantity])).toEqual([['E2E ווסט', 2], ['E2E קסדה', 1]]);
    expect(state.holdings.find((h: { itemName: string }) => h.itemName === 'E2E קסדה').lineNotes).toBe('נלקח על ידי הרס"פ');
    expect(state.suggestedReceiptNo).toBe('4421');
  });

  it('shows what is held and what is left on the shelf, and leaves מצבה alone', async () => {
    const vest = (await items()).find((i) => i.id === item.vest);
    expect(vest).toMatchObject({ stockQty: 10, heldQty: 2, availableQty: 8 });
  });

  it('refuses a form that changes nothing, and a first form with no lines', async () => {
    await sign('qm', soldier.a, [{ itemId: item.vest, quantity: 2 }, { itemId: item.helmet, quantity: 1 }]).expect(400);
    await sign('qm', soldier.b, []).expect(400);
  });

  it('a change is a new form that supersedes the old, with only the difference as movements', async () => {
    const res = await sign('qm', soldier.a, [{ itemId: item.vest, quantity: 3 }, { itemId: item.helmet, quantity: 1 }], { receiptNo: '9000' }).expect(201);
    expect(res.body).toMatchObject({ kind: 'UPDATE', formNo: 2, supersedesFormId: firstForm, receiptNo: '9000' });
    const moves = await ownerQuery<{ kind: string; quantity: number }>(`SELECT kind, quantity FROM qm_movements WHERE form_id = $1`, [res.body.id]);
    expect(moves).toEqual([{ kind: 'ISSUE', quantity: 1 }]);
  });

  it('a typed receipt number is the form’s own and never changes the soldier’s armory number', async () => {
    const [row] = await ownerQuery<{ receipt_no: string }>(`SELECT receipt_no FROM soldiers WHERE id = $1`, [soldier.a]);
    expect(row?.receipt_no).toBe('4421');
  });

  it('taking items away records returns for just those, and an empty list returns everything', async () => {
    const part = await sign('qm', soldier.a, [{ itemId: item.vest, quantity: 1 }]).expect(201);
    expect(part.body.kind).toBe('RETURN');
    const moves = await ownerQuery<{ kind: string; quantity: number; name: string }>(`SELECT kind::text AS kind, quantity, item_name_snapshot AS name FROM qm_movements WHERE form_id = $1`, [part.body.id]);
    expect(moves).toHaveLength(2);
    expect(moves).toEqual(expect.arrayContaining([
      { kind: 'RETURN', quantity: 1, name: 'E2E קסדה' },
      { kind: 'RETURN', quantity: 2, name: 'E2E ווסט' },
    ]));
    expect(part.body.signatureImage).toBeNull();
    const all = await sign('qm', soldier.a, []).expect(201);
    expect(all.body).toMatchObject({ kind: 'RETURN', lines: [], signatureImage: null });
    expect((await stateOf(soldier.a)).holdings).toEqual([]);
    expect((await items()).find((i) => i.id === item.vest)).toMatchObject({ stockQty: 10, heldQty: 0, availableQty: 10 });
  });

  it('after a return he can be issued again, and the new form supersedes the return', async () => {
    const res = await sign('qm', soldier.a, [{ itemId: item.helmet, quantity: 1 }]).expect(201);
    expect(res.body.kind).toBe('ISSUE');
    expect(res.body.supersedesFormId).not.toBeNull();
    await sign('qm', soldier.a, []).expect(201);
  });
});

describe('stock', () => {
  it('refuses more than is on the shelf, naming what is available', async () => {
    const res = await sign('qm', soldier.b, [{ itemId: item.vest, quantity: 11 }]).expect(409);
    expect(JSON.stringify(res.body)).toContain('פנויים 10');
    expect((await stateOf(soldier.b)).holdings).toEqual([]);
  });

  it('lets the stock be raised when the soldier really holds more than the books say, once the operator confirmed', async () => {
    const stretcher = (await runAsBattalion(B, () => prisma.qmItem.create({ data: { name: 'E2E אלונקה', stockQty: 5 } }))).id;
    await ownerExec(`INSERT INTO qm_movements (id, battalion_id, item_id, item_name_snapshot, kind, quantity, actor_user_id, actor_name_snapshot) SELECT gen_random_uuid()::text, '${B}', '${stretcher}', 'E2E אלונקה', 'OPENING', 5, id, 'x' FROM users LIMIT 1`);
    await sign('qm', soldier.b, [{ itemId: stretcher, quantity: 5 }]).expect(201);
    // A sixth is refused, with what is short, until it is confirmed.
    const refused = await sign('qm', soldier.b, [{ itemId: stretcher, quantity: 6 }]).expect(409);
    expect(refused.body).toMatchObject({ code: 'QM_OVER_STOCK', shortages: [{ itemId: stretcher, needed: 1, available: 0, shortBy: 1 }] });
    expect((await stateOf(soldier.b)).holdings.find((h: { itemId: string }) => h.itemId === stretcher)?.quantity).toBe(5);

    await sign('qm', soldier.b, [{ itemId: stretcher, quantity: 6 }], { raiseStock: true }).expect(201);
    const [row] = await ownerQuery<{ stock_qty: number }>(`SELECT stock_qty FROM qm_items WHERE id = $1`, [stretcher]);
    expect(row?.stock_qty).toBe(6);
    const [intake] = await ownerQuery<{ quantity: number; reason: string }>(`SELECT quantity, reason FROM qm_movements WHERE item_id = $1 AND kind = 'INTAKE'`, [stretcher]);
    expect(intake).toMatchObject({ quantity: 1 });
    expect(intake?.reason).toContain('הועלתה');
    // Confirming when nothing is short changes nothing: the flag is not a license to inflate the stock.
    await sign('qm', soldier.b, [{ itemId: stretcher, quantity: 5 }], { raiseStock: true }).expect(201);
    expect((await ownerQuery<{ stock_qty: number }>(`SELECT stock_qty FROM qm_items WHERE id = $1`, [stretcher]))[0]?.stock_qty).toBe(6);
    await sign('qm', soldier.b, []).expect(201);
  });

  it('counts what other soldiers hold against the shelf', async () => {
    await sign('qm', soldier.b, [{ itemId: item.vest, quantity: 8 }]).expect(201);
    await sign('qm', soldier.c, [{ itemId: item.vest, quantity: 3 }]).expect(409);
    await sign('qm', soldier.c, [{ itemId: item.vest, quantity: 2 }]).expect(201);
  });

  it('will not write off what soldiers are holding, only what is on the shelf', async () => {
    const res = await api('post', `/items/${item.vest}/write-off`, 'qm').send({ quantity: 1, reason: 'אבד' }).expect(409);
    expect(JSON.stringify(res.body)).toContain('אצל חיילים');
    await sign('qm', soldier.c, []).expect(201);
    await api('post', `/items/${item.vest}/write-off`, 'qm').send({ quantity: 2, reason: 'בלה' }).expect(201);
    await sign('qm', soldier.b, []).expect(201);
  });

  it('cannot issue the last unit to two soldiers at once', async () => {
    const [x, y] = await Promise.all([
      sign('qm', soldier.b, [{ itemId: item.last, quantity: 1 }]),
      sign('qm', soldier.c, [{ itemId: item.last, quantity: 1 }]),
    ]);
    expect([x.status, y.status].sort()).toEqual([201, 409]);
    expect((await items()).find((i) => i.id === item.last)).toMatchObject({ stockQty: 1, heldQty: 1, availableQty: 0 });
  });

  it('cannot sign two changes for one soldier at once', async () => {
    const results = await Promise.all(
      Array.from({ length: 3 }, (_, n) => sign('qm', soldier.a, [{ itemId: item.helmet, quantity: n + 1 }])),
    );
    expect(results.filter((r) => r.status === 201).length).toBeGreaterThanOrEqual(1);
    const forms = await ownerQuery<{ n: string }>(`SELECT count(*)::text AS n FROM qm_forms f WHERE f.soldier_id = $1 AND NOT EXISTS (SELECT 1 FROM qm_forms s WHERE s.supersedes_form_id = f.id)`, [soldier.a]);
    expect(forms[0]?.n).toBe('1');
  });
});

describe('the records agree', () => {
  it('מצבה equals what the stock movements add up to, however much was issued and returned', async () => {
    const rows = await ownerQuery<{ id: string; stock: number; summed: string }>(
      `SELECT i.id, i.stock_qty AS stock,
              COALESCE(SUM(CASE m.kind::text WHEN 'WRITE_OFF' THEN -m.quantity WHEN 'ISSUE' THEN 0 WHEN 'RETURN' THEN 0 ELSE m.quantity END), 0)::text AS summed
       FROM qm_items i LEFT JOIN qm_movements m ON m.item_id = i.id WHERE i.battalion_id = '${B}' GROUP BY i.id`,
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(String(r.stock)).toBe(r.summed);
  });

  it('every soldier’s holdings equal the lines of his latest form', async () => {
    for (const id of [soldier.a, soldier.b, soldier.c]) {
      const held = await ownerQuery<{ item_id: string; quantity: number }>(`SELECT item_id, quantity FROM qm_holdings WHERE soldier_id = $1 ORDER BY item_id`, [id]);
      const latest = await ownerQuery<{ item_id: string; quantity: number }>(
        `SELECT l.item_id, l.quantity FROM qm_form_lines l WHERE l.form_id = (SELECT id FROM qm_forms WHERE soldier_id = $1 ORDER BY form_no DESC LIMIT 1) ORDER BY l.item_id`,
        [id],
      );
      expect(held).toEqual(latest);
    }
  });

  it('numbers the forms 1, 2, 3 within the battalion with no gaps', async () => {
    const rows = await ownerQuery<{ form_no: number }>(`SELECT form_no FROM qm_forms WHERE battalion_id = '${B}' ORDER BY form_no`);
    expect(rows.map((r) => r.form_no)).toEqual(rows.map((_, i) => i + 1));
  });
});

describe('who may be handed equipment', () => {
  it('refuses a soldier who is not מחויל, like a weapon in the armory, but still takes his equipment back', async () => {
    const outsider = (await runAsBattalion(B, () => prisma.soldier.create({ data: { firstName: 'לאמחויל', lastName: 'E2E-טפסים', company: 'A', personalNumber: '7799001' } }))).id;
    expect((await stateOf(outsider)).enlistment).toBe('not-enlisted');
    const res = await sign('qm', outsider, [{ itemId: item.vest, quantity: 1 }]).expect(400);
    expect(res.body.message).toContain('אינו מחויל');
    expect((await stateOf(soldier.a)).enlistment).toBe('enlisted');
    // Taking back is never gated: put one on his name the way an import would, then clear it.
    await ownerExec(`INSERT INTO qm_holdings (id, battalion_id, soldier_id, item_id, quantity) VALUES (gen_random_uuid()::text, '${B}', '${outsider}', '${item.vest}', 1)`);
    await api('post', '/forms', 'qm').send({ soldierId: outsider, lines: [] }).expect(201);
  });
});

describe('the evidence', () => {
  it('cannot be edited or deleted, form or lines, even by the database owner', async () => {
    const [form] = await ownerQuery<{ id: string }>(`SELECT id FROM qm_forms WHERE battalion_id = '${B}' LIMIT 1`);
    await expect(ownerExec(`UPDATE qm_forms SET notes = 'x' WHERE id = '${form?.id}'`)).rejects.toThrow(/append-only/);
    await expect(ownerExec(`DELETE FROM qm_forms WHERE id = '${form?.id}'`)).rejects.toThrow(/append-only/);
    await expect(ownerExec(`UPDATE qm_form_lines SET quantity = 99 WHERE form_id = '${form?.id}'`)).rejects.toThrow(/append-only/);
  });

  it('takes back with no signature at all, but never hands equipment over without one', async () => {
    const give = (extra: object) => api('post', '/forms', 'qm').send({ soldierId: soldier.c, lines: [{ itemId: item.vest, quantity: 1 }], ...extra });
    await give({}).expect(400);
    const issued = await give({ signatureImage: PNG }).expect(201);
    expect(issued.body.signatureImage).toBe(PNG);
    const back = await api('post', '/forms', 'qm').send({ soldierId: soldier.c, lines: [] }).expect(201);
    expect(back.body).toMatchObject({ kind: 'RETURN', signatureImage: null });
    expect((await stateOf(soldier.c)).holdings).toEqual([]);
  });

  it('refuses a malformed signature, an unknown item and a repeated item before anything is written', async () => {
    const before = (await stateOf(soldier.b)).holdings;
    await sign('qm', soldier.b, [{ itemId: item.vest, quantity: 1 }], { signatureImage: 'not-a-png' }).expect(400);
    await sign('qm', soldier.b, [{ itemId: '00000000-0000-4000-8000-000000000999', quantity: 1 }]).expect(404);
    await sign('qm', soldier.b, [{ itemId: item.vest, quantity: 1 }, { itemId: item.vest, quantity: 2 }]).expect(400);
    expect((await stateOf(soldier.b)).holdings).toEqual(before);
  });

  it('an ISSUE or RETURN movement without a soldier and a form is refused by the database', async () => {
    const [actor] = await ownerQuery<{ id: string }>(`SELECT id FROM users WHERE username = '${NAMES.admin}'`);
    await expect(
      ownerExec(
        `INSERT INTO qm_movements (id, battalion_id, item_id, item_name_snapshot, kind, quantity, actor_user_id, actor_name_snapshot)
         VALUES (gen_random_uuid()::text, '${B}', '${item.vest}', 'x', 'ISSUE', 1, '${actor?.id}', 'x')`,
      ),
    ).rejects.toThrow(/has_soldier_and_form/);
  });
});

describe('the sheet', () => {
  it('prints with the wording of what the form did, and carries the soldier, the receipt and the lines', async () => {
    const issued = await sign('qm', soldier.b, [{ itemId: item.vest, quantity: 1, lineNotes: 'מידה L' }], { receiptNo: '7777' }).expect(201);
    const page = await api('get', `/forms/${issued.body.id}/print`, 'qm').expect(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.text).toContain('שובר ציוד אפסנאות');
    expect(page.text).toContain('E2E ווסט');
    expect(page.text).toContain('מידה L');
    expect(page.text).toContain('7777');
    expect(page.text).toContain('רון E2E-טפסים');

    const pdf = await api('get', `/forms/${issued.body.id}/pdf`, 'qm').expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(pdf.body).subarray(0, 5).toString()).toBe('%PDF-');

    // A company's holders' latest forms, in one document: HTML and PDF.
    const batch = await api('get', '/forms/company-print?company=A', 'qm').expect(200);
    expect(batch.headers['content-type']).toContain('text/html');
    expect(batch.text).toContain('רון E2E-טפסים');
    expect(batch.text).toContain('pdf-btn');
    const batchPdf = await api('get', '/forms/company-pdf?company=A', 'qm').expect(200);
    expect(Buffer.from(batchPdf.body).subarray(0, 5).toString()).toBe('%PDF-');
    const summary = await api('get', '/forms/company-print/summary?company=A', 'qm').expect(200);
    expect(summary.body.forms).toBeGreaterThan(0);
    expect(summary.body).toHaveProperty('withoutForm');
    await api('get', '/forms/company-print', 'qm').expect(400);

    const back = await sign('qm', soldier.b, []).expect(201);
    const returned = await api('get', `/forms/${back.body.id}/print`, 'qm').expect(200);
    expect(returned.text).toContain('החזרה');
    expect(returned.text).toContain('אינה טעונה חתימה');
  });

  it('lists a soldier’s forms newest first without the heavy signature, and another battalion sees none', async () => {
    const list = await api('get', `/forms?soldierId=${soldier.a}`, 'qm').expect(200);
    expect(list.body.total).toBeGreaterThan(1);
    expect(list.body.rows[0].formNo).toBeGreaterThan(list.body.rows[1].formNo);
    expect(list.body.rows[0]).not.toHaveProperty('signatureImage');
    expect((await api('get', '/forms', 'other').expect(200)).body).toEqual({ rows: [], total: 0 });
  });
});
