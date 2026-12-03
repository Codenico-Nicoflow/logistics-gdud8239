/**
 * The Excel import. Real workbooks built in memory, posted as the raw body the screen sends. Proves that a preview
 * saves nothing, that a blocked import saves nothing, that a commit records opening balances without inventing a
 * signature, that running it twice changes nothing more, and that it never touches what was signed. One battalion of its own.
 */
import 'dotenv/config';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module';
import { useBodyParsers } from '../src/common/body-parsers';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { runAsBattalion } from '../src/tenancy/tenant-context';
import { enlistEveryone } from './enlist';
import { ownerExec, ownerExecUnguarded, ownerQuery } from './owner';

const B = '00000000-0000-4000-8000-0000000c0e01';
const OTHER = '00000000-0000-4000-8000-0000000c0e02';
const PASSWORD = 'e2e-qi-password-123';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const NAMES = { admin: 'e2e_qi_admin', qm: 'e2e_qi_staff', other: 'e2e_qi_other' } as const;

let app: NestExpressApplication;
let prisma: PrismaService;
const jars: Record<string, string> = {};
const s: Record<'dana' | 'ron' | 'alon' | 'signed', string> = { dana: '', ron: '', alon: '', signed: '' };

type Who = keyof typeof NAMES;
const post = (who: Who, body: Buffer | string, query = '', type = XLSX) =>
  request(app.getHttpServer()).post(`/api/quartermaster/import${query}`).set('Cookie', jars[who] as string).set('Content-Type', type).send(body);
const preview = (who: Who, file: Buffer) => post(who, file);
const commit = (who: Who, file: Buffer, extra = '') => post(who, file, `?commit=true${extra}`);
const previewWith = (who: Who, file: Buffer, extra: string) => post(who, file, `?${extra}`);

type Sheet = { soldiers?: (string | number | null)[][]; summary?: (string | number | null)[][]; rasaps?: (string | number | null)[][] };

/** A workbook shaped like the battalion's. Defaults are a small, valid one; each test changes what it is about. */
async function workbook(over: Sheet = {}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const summary = wb.addWorksheet('מסכם');
  summary.addRow(['מסכם']);
  summary.addRow(['פריט', 'שם רשמי', 'מצבה']);
  for (const r of over.summary ?? [['E2E ווסט', 'ווסט', 30], ['E2E שולחן', 'שולחן', null], ['E2E קסדה', 'קסדה', 12]]) summary.addRow(r);

  const tab = wb.addWorksheet('פלוגה א');
  tab.addRow(['פלוגה א']);
  tab.addRow(['שם החייל', 'מ.א', 'טלפון', 'הערות', 'E2E ווסט', 'E2E קסדה', 'פריט חדש']);
  for (const r of over.soldiers ?? [
    ['דנה', '9101', null, null, 2, 1],
    ['רון', '9102', null, null, 1, null],
    ['נעדר מהאפליקציה', '9199', null, null, 1, null],
  ]) tab.addRow(r);

  const rasaps = wb.addWorksheet('רספים');
  rasaps.addRow(['רספים']);
  rasaps.addRow(['הסבר']);
  rasaps.addRow(['פלוגה א · רס״פ אלון']);
  rasaps.addRow(['פריט', 'כמות', 'הערה']);
  for (const r of over.rasaps ?? [['E2E שולחן', 3, 'נלקח על ידי הסמל']]) rasaps.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function cleanup(): Promise<void> {
  const ids = `'${B}','${OTHER}'`;
  await ownerExecUnguarded(
    `DELETE FROM qm_count_lines WHERE battalion_id IN (${ids});
     DELETE FROM qm_counts WHERE battalion_id IN (${ids});
     DELETE FROM qm_movements WHERE battalion_id IN (${ids});
     DELETE FROM qm_form_lines WHERE battalion_id IN (${ids});
     DELETE FROM qm_forms WHERE battalion_id IN (${ids})`,
  );
  for (const t of ['qm_company_rasaps', 'qm_holdings', 'qm_form_counters', 'qm_items', 'soldier_enlistments', 'service_periods', 'soldiers', 'app_settings', 'security_events']) {
    await ownerExec(`DELETE FROM ${t} WHERE battalion_id IN (${ids})`);
  }
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_qi_%'`);
  await ownerExec(`DELETE FROM companies WHERE battalion_id IN (${ids})`);
  await ownerExec(`DELETE FROM battalions WHERE id IN (${ids})`);
}

const counts = async () =>
  (await ownerQuery<{ items: string; forms: string; moves: string; holdings: string; rasaps: string }>(
    `SELECT (SELECT count(*) FROM qm_items WHERE battalion_id = '${B}')::text AS items,
            (SELECT count(*) FROM qm_forms WHERE battalion_id = '${B}')::text AS forms,
            (SELECT count(*) FROM qm_movements WHERE battalion_id = '${B}')::text AS moves,
            (SELECT count(*) FROM qm_holdings WHERE battalion_id = '${B}')::text AS holdings,
            (SELECT count(*) FROM qm_company_rasaps WHERE battalion_id = '${B}')::text AS rasaps`,
  ))[0];

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>();
  useBodyParsers(app);
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.init();
  prisma = app.get(PrismaService);
  await cleanup();

  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E ייבוא', 'E2E-QI'), ('${OTHER}', 'E2E אחר', 'E2E-QJ')`);
  await ownerExec(
    `INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES (gen_random_uuid()::text, '${B}', 'A', 'פלוגה א', 1), (gen_random_uuid()::text, '${OTHER}', 'A', 'פלוגה א', 1)`,
  );
  await ownerExec(`INSERT INTO app_settings (battalion_id, key, value, updated_at) VALUES ('${B}', 'module.quartermaster', 'true', now()), ('${OTHER}', 'module.quartermaster', 'true', now())`);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const user = (battalionId: string, username: string, data: { role: 'admin' | 'logistics'; armoryAccess?: boolean; quartermasterAccess?: boolean }) =>
    runAsBattalion(battalionId, () => prisma.user.create({ data: { username, displayName: username, passwordHash, battalionId, ...data } }));
  await user(B, NAMES.admin, { role: 'admin' });
  await user(B, NAMES.qm, { role: 'logistics', armoryAccess: false, quartermasterAccess: true });
  await user(OTHER, NAMES.other, { role: 'admin' });
  for (const [key, username] of Object.entries(NAMES)) {
    const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password: PASSWORD }).expect(200);
    jars[key] = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  }
  const person = (battalionId: string, firstName: string, personalNumber: string) =>
    runAsBattalion(battalionId, () => prisma.soldier.create({ data: { firstName, lastName: 'E2E-ייבוא', company: 'A', personalNumber } }));
  s.dana = (await person(B, 'דנה', '9101')).id;
  s.ron = (await person(B, 'רון', '9102')).id;
  s.alon = (await person(B, 'אלון', '9103')).id;
  s.signed = (await person(B, 'חתום', '9104')).id;
  await enlistEveryone(prisma, B);
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('what is accepted', () => {
  it('is for admin only: a logistics user with אפסנאות is refused, and another battalion cannot reach these soldiers', async () => {
    await preview('qm', await workbook()).expect(403);
    const other = await preview('other', await workbook()).expect(201);
    expect(other.body.plan.totals.soldiersImport).toBe(0);
  });

  it('refuses a body that is not a workbook, an empty body, and a file of the wrong type', async () => {
    await post('admin', Buffer.from('not a zip at all')).expect(400);
    await post('admin', Buffer.from('PKbroken zip content that is not a workbook')).expect(400);
    await post('admin', Buffer.alloc(0)).expect(400);
    await post('admin', JSON.stringify({ x: 1 }), '', 'application/json').expect(400);
  });

  it('refuses a workbook with nothing it recognises', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('x').addRow(['hello']);
    await preview('admin', Buffer.from(await wb.xlsx.writeBuffer())).expect(400);
  });
});

describe('the preview', () => {
  it('says what would happen and saves nothing', async () => {
    const before = await counts();
    const res = await preview('admin', await workbook()).expect(201);
    const { plan } = res.body;
    expect(plan.totals).toMatchObject({ itemsNew: 3, soldiersImport: 3, soldiersUnmatched: 1 });
    expect(plan.items.find((i: { name: string }) => i.name === 'E2E ווסט')).toMatchObject({ stock: 30, isNew: true, showInGrid: true });
    expect(plan.items.find((i: { name: string }) => i.name === 'E2E שולחן')).toMatchObject({ showInGrid: false });
    expect(plan.problems.some((p: { text: string }) => p.text.includes('נעדר מהאפליקציה'))).toBe(true);
    expect(await counts()).toEqual(before);
  });
});

describe('a blocked import', () => {
  it('saves nothing and says why', async () => {
    const tab = await workbook();
    // A company the app does not have.
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Uint8Array.from(tab).buffer);
    wb.getWorksheet('פלוגה א')!.name = 'פלוגה ד';
    const bad = Buffer.from(await wb.xlsx.writeBuffer());
    const before = await counts();
    const res = await commit('admin', bad).expect(409);
    expect(JSON.stringify(res.body)).toContain('פלוגה ד');
    expect(await counts()).toEqual(before);
  });
});

describe('the import', () => {
  it('creates the catalog, an unsigned opening form per soldier, the opening stock and the רס"פ', async () => {
    const res = await commit('admin', await workbook()).expect(201);
    // דנה, רון, and אלון (the רס"פ, from the רספים sheet). The unmatched soldier is left out.
    expect(res.body.result).toMatchObject({ itemsCreated: 3, forms: 3, rasapsSet: 1, units: 2 + 1 + 1 + 3 });

    const forms = await ownerQuery<{ kind: string; signature_image: string | null; issued_by_name_snapshot: string }>(
      `SELECT kind::text, signature_image, issued_by_name_snapshot FROM qm_forms WHERE battalion_id = '${B}'`,
    );
    expect(forms).toHaveLength(3);
    expect(forms.every((f) => f.kind === 'OPENING' && f.signature_image === null)).toBe(true);

    const items = (await request(app.getHttpServer()).get('/api/quartermaster/items').set('Cookie', jars.admin as string).expect(200)).body as { name: string; stockQty: number; heldQty: number; availableQty: number; showInGrid: boolean }[];
    expect(items.find((i) => i.name === 'E2E ווסט')).toMatchObject({ stockQty: 30, heldQty: 3, availableQty: 27, showInGrid: true });
    expect(items.find((i) => i.name === 'E2E שולחן')).toMatchObject({ stockQty: 3, heldQty: 3, showInGrid: false });
  });

  it('records the opening balance as movements with the reason, without moving מצבה', async () => {
    const rows = await ownerQuery<{ kind: string; reason: string | null }>(`SELECT kind::text, reason FROM qm_movements WHERE battalion_id = '${B}' AND kind::text = 'ISSUE'`);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.reason === 'יתרת פתיחה')).toBe(true);
    const [stock] = await ownerQuery<{ stock: number; summed: string }>(
      `SELECT i.stock_qty AS stock,
              COALESCE(SUM(CASE m.kind::text WHEN 'WRITE_OFF' THEN -m.quantity WHEN 'ISSUE' THEN 0 WHEN 'RETURN' THEN 0 ELSE m.quantity END), 0)::text AS summed
       FROM qm_items i LEFT JOIN qm_movements m ON m.item_id = i.id WHERE i.battalion_id = '${B}' AND i.name = 'E2E ווסט' GROUP BY i.id`,
    );
    expect(String(stock?.stock)).toBe(stock?.summed);
  });

  it('keeps the file’s order in the catalog, not alphabetical, so the shelf is counted in the order of the sheet', async () => {
    const list = (await request(app.getHttpServer()).get('/api/quartermaster/items').set('Cookie', jars.admin as string).expect(200)).body as { name: string }[];
    // The summary says ווסט, שולחן, קסדה; alphabetically it would be ווסט, קסדה, שולחן.
    expect(list.map((i) => i.name)).toEqual(['E2E ווסט', 'E2E שולחן', 'E2E קסדה']);
    const summary = (await request(app.getHttpServer()).get('/api/quartermaster/summary').set('Cookie', jars.admin as string).expect(200)).body as { rows: { name: string }[] };
    expect(summary.rows.map((r) => r.name)).toEqual(['E2E ווסט', 'E2E שולחן', 'E2E קסדה']);
  });

  it('puts an item added by hand after them, not in front', async () => {
    await request(app.getHttpServer()).post('/api/quartermaster/items').set('Cookie', jars.admin as string).send({ name: 'E2E ידני' }).expect(201);
    const list = (await request(app.getHttpServer()).get('/api/quartermaster/items').set('Cookie', jars.admin as string).expect(200)).body as { name: string }[];
    expect(list.map((i) => i.name).at(-1)).toBe('E2E ידני');
  });

  it('shows in the grid and names the רס"פ with his unit equipment and the note', async () => {
    const grid = (await request(app.getHttpServer()).get('/api/quartermaster/grid?company=A').set('Cookie', jars.admin as string).expect(200)).body as {
      soldiers: { id: string; cells: Record<string, number>; isRasap: boolean; hiddenKinds: number }[];
    };
    expect(grid.soldiers.find((x) => x.id === s.dana)?.cells).toBeTruthy();
    const alon = grid.soldiers.find((x) => x.id === s.alon);
    expect(alon).toMatchObject({ isRasap: true, hiddenKinds: 1 });
    const rasaps = (await request(app.getHttpServer()).get('/api/quartermaster/rasaps').set('Cookie', jars.admin as string).expect(200)).body as {
      company: string;
      rasaps: { soldier: { id: string }; holdings: { itemName: string; lineNotes: string | null }[] }[];
    }[];
    const mine = rasaps.find((c) => c.company === 'A')?.rasaps;
    expect(mine).toHaveLength(1);
    expect(mine?.[0]?.holdings).toEqual([expect.objectContaining({ itemName: 'E2E שולחן', lineNotes: 'נלקח על ידי הסמל' })]);
  });

  it('prints the opening form as unsigned, with its own wording', async () => {
    const [form] = await ownerQuery<{ id: string }>(`SELECT id FROM qm_forms WHERE battalion_id = '${B}' AND soldier_id = '${s.dana}'`);
    const page = await request(app.getHttpServer()).get(`/api/quartermaster/forms/${form?.id}/print`).set('Cookie', jars.admin as string).expect(200);
    expect(page.text).toContain('יתרת פתיחה');
    expect(page.text).toContain('לא נחתם');
  });

  it('is followed by a real signed form that replaces it', async () => {
    const [vest] = await ownerQuery<{ id: string }>(`SELECT id FROM qm_items WHERE battalion_id = '${B}' AND name = 'E2E ווסט'`);
    const res = await request(app.getHttpServer())
      .post('/api/quartermaster/forms')
      .set('Cookie', jars.admin as string)
      .send({ soldierId: s.dana, signatureImage: PNG, lines: [{ itemId: vest?.id, quantity: 3 }] })
      .expect(201);
    expect(res.body.kind).toBe('UPDATE');
    expect(res.body.supersedesFormId).not.toBeNull();
  });

  it('re-orders existing items to a new order in the file, and only their place: stock and the rest stay', async () => {
    const swapped = await workbook({ summary: [['E2E קסדה', 'קסדה', 12], ['E2E שולחן', 'שולחן', null], ['E2E ווסט', 'ווסט', 30]] });
    const before = (await request(app.getHttpServer()).get('/api/quartermaster/items').set('Cookie', jars.admin as string).expect(200)).body as { name: string; stockQty: number }[];
    const res = await commit('admin', swapped).expect(201);
    expect(res.body.plan.totals.itemsReordered).toBe(2);
    expect(res.body.result).toMatchObject({ itemsCreated: 0, itemsReordered: 2, forms: 0 });
    const after = (await request(app.getHttpServer()).get('/api/quartermaster/items').set('Cookie', jars.admin as string).expect(200)).body as { name: string; stockQty: number }[];
    expect(after.map((i) => i.name).slice(0, 3)).toEqual(['E2E קסדה', 'E2E שולחן', 'E2E ווסט']);
    for (const b of before) expect(after.find((a) => a.name === b.name)?.stockQty).toBe(b.stockQty);
    // And back to the original order, so the test below sees what it expects.
    await commit('admin', await workbook()).expect(201);
  });

  it('is a re-import that reports nothing to reorder when the order is already the file’s', async () => {
    const res = await preview('admin', await workbook()).expect(201);
    expect(res.body.plan.totals.itemsReordered).toBe(0);
  });

  it('changes nothing when run again: soldiers with forms are left alone and existing items keep their stock', async () => {
    const before = await counts();
    const res = await commit('admin', await workbook()).expect(201);
    expect(res.body.result).toMatchObject({ itemsCreated: 0, forms: 0, rasapsSet: 0 });
    expect(await counts()).toEqual(before);
    expect(res.body.plan.items.every((i: { isNew: boolean }) => !i.isNew)).toBe(true);
  });
});

describe('what was signed', () => {
  it('is never touched: a soldier who already has a signed form is skipped, whatever the file says', async () => {
    const [vest] = await ownerQuery<{ id: string }>(`SELECT id FROM qm_items WHERE battalion_id = '${B}' AND name = 'E2E ווסט'`);
    await request(app.getHttpServer())
      .post('/api/quartermaster/forms')
      .set('Cookie', jars.admin as string)
      .send({ soldierId: s.signed, signatureImage: PNG, lines: [{ itemId: vest?.id, quantity: 1 }] })
      .expect(201);
    const file = await workbook({ soldiers: [['חתום', '9104', null, null, 5, null]] });
    const res = await commit('admin', file).expect(201);
    expect(res.body.plan.soldiers.find((x: { soldierId: string }) => x.soldierId === s.signed)).toMatchObject({ status: 'has-equipment' });
    const held = await ownerQuery<{ quantity: number }>(`SELECT quantity FROM qm_holdings WHERE soldier_id = '${s.signed}'`);
    expect(held).toEqual([{ quantity: 1 }]);
  });

  it('blocks when an existing item’s shelf cannot cover what the file hands out', async () => {
    const [ron] = await ownerQuery<{ id: string }>(`SELECT id FROM soldiers WHERE battalion_id = '${B}' AND first_name = 'גל' LIMIT 1`);
    expect(ron).toBeUndefined();
    const fresh = await runAsBattalion(B, () => prisma.soldier.create({ data: { firstName: 'גל', lastName: 'E2E-ייבוא', company: 'A', personalNumber: '9105' } }));
    const file = await workbook({ soldiers: [['גל', '9105', null, null, 999, null]] });
    const res = await commit('admin', file).expect(409);
    expect(JSON.stringify(res.body)).toContain('פנויים');
    expect(await ownerQuery(`SELECT 1 FROM qm_holdings WHERE soldier_id = '${fresh.id}'`)).toHaveLength(0);
  });
});

type Block = { title: string; rows: [string, number, string?][] };

/** A workbook whose רס"פים sheet has the given blocks side by side, as the real one does, plus one soldier on a company tab. */
async function blocksWorkbook(blocks: Block[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const summary = wb.addWorksheet('מסכם');
  summary.addRow(['מסכם']);
  summary.addRow(['פריט', 'שם רשמי', 'מצבה']);
  summary.addRow(['E2E צרפ', 'צר"פ', 100]);
  summary.addRow(['E2E אלונקה', 'אלונקה', 10]);
  const tab = wb.addWorksheet('פלוגה א');
  tab.addRow(['פלוגה א']);
  tab.addRow(['שם החייל', 'מ.א', 'טלפון', 'הערות', 'E2E אלונקה']);
  tab.addRow(['דנה', '9101', null, null, 1]);
  const sheet = wb.addWorksheet('רספים');
  sheet.addRow(['רספים']);
  sheet.addRow(['הסבר']);
  const titles = sheet.addRow([]);
  const header = sheet.addRow([]);
  blocks.forEach((b, i) => {
    const c = i * 4 + 1;
    titles.getCell(c).value = b.title;
    header.getCell(c).value = 'פריט';
    header.getCell(c + 1).value = 'כמות';
    header.getCell(c + 2).value = 'הערה';
  });
  const longest = Math.max(...blocks.map((b) => b.rows.length));
  for (let r = 0; r < longest; r++) {
    const row = sheet.addRow([]);
    blocks.forEach((b, i) => {
      const line = b.rows[r];
      if (!line) return;
      const c = i * 4 + 1;
      row.getCell(c).value = line[0];
      row.getCell(c + 1).value = line[1];
      if (line[2]) row.getCell(c + 2).value = line[2];
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('blocks the app cannot place', () => {
  const BLOCKS: Block[] = [
    { title: 'פלוגה א · רס״פ סלאח', rows: [['E2E צרפ', 30, 'נלקח על ידי הסמל']] },
    { title: 'רבנות · רס״פ אפרים', rows: [['E2E צרפ', 5]] },
    { title: 'רפואה', rows: [['E2E צרפ', 40], ['E2E אלונקה', 2]] },
  ];

  it('are left out, and said so, unless creating the missing is asked for', async () => {
    const res = await previewWith('admin', await blocksWorkbook(BLOCKS), 'createMissing=false').expect(201);
    expect(res.body.plan.totals).toMatchObject({ companiesCreated: 0, soldiersCreated: 0 });
    expect(res.body.plan.problems.some((p: { text: string }) => p.text.includes('רבנות'))).toBe(true);
  });

  it('are previewed with exactly what would be created, and nothing is saved by the preview', async () => {
    const before = await counts();
    const res = await previewWith('admin', await blocksWorkbook(BLOCKS), 'createMissing=true').expect(201);
    const { plan } = res.body;
    expect(plan.newCompanies.map((c: { name: string }) => c.name).sort()).toEqual(['רבנות', 'רפואה']);
    expect(plan.totals).toMatchObject({ companiesCreated: 2, soldiersCreated: 3 });
    const made = plan.soldiers.filter((s: { create: unknown }) => s.create).map((s: { name: string }) => s.name).sort();
    expect(made).toEqual(['אפרים (רס"פ זמני)', 'רס"פ רפואה', 'סלאח (רס"פ זמני)'].sort());
    expect(await counts()).toEqual(before);
  });

  it('create the companies and stand-in רס"פים, hold the whole equipment on them and name them רס"פים', async () => {
    const res = await commit('admin', await blocksWorkbook(BLOCKS), '&createMissing=true').expect(201);
    expect(res.body.result).toMatchObject({ companiesCreated: 2, soldiersCreated: 3, rasapsSet: 3 });

    const companies = await ownerQuery<{ name: string }>(`SELECT name FROM companies WHERE battalion_id = '${B}' AND name IN ('רבנות', 'רפואה')`);
    expect(companies.map((c) => c.name).sort()).toEqual(['רבנות', 'רפואה']);
    const stand = await ownerQuery<{ first_name: string; last_name: string; company_name: string; notes: string | null }>(
      `SELECT s.first_name, s.last_name, c.name AS company_name, s.notes FROM soldiers s JOIN companies c ON c.battalion_id = s.battalion_id AND c.code = s.company
       WHERE s.battalion_id = '${B}' AND (s.last_name = '(רס"פ זמני)' OR s.first_name = 'רס"פ') ORDER BY s.first_name`,
    );
    expect(stand.map((x) => `${x.first_name}|${x.last_name}|${x.company_name}`)).toEqual(['סלאח|(רס"פ זמני)|פלוגה א', 'אפרים|(רס"פ זמני)|רבנות', 'רס"פ|רפואה|רפואה'].sort());
    expect(stand.every((x) => (x.notes ?? '').includes('זמני'))).toBe(true);

    const rasaps = (await request(app.getHttpServer()).get('/api/quartermaster/rasaps').set('Cookie', jars.admin as string).expect(200)).body as {
      company: string;
      companyName: string;
      rasaps: { soldier: { firstName: string }; totalUnits: number; holdings: { itemName: string; lineNotes: string | null }[] }[];
    }[];
    const medical = rasaps.find((c) => c.companyName === 'רפואה');
    expect(medical?.rasaps).toHaveLength(1);
    expect(medical?.rasaps[0]?.totalUnits).toBe(42);
    const alpha = rasaps.find((c) => c.companyName === 'פלוגה א');
    expect(alpha?.rasaps.map((r) => r.soldier.firstName)).toContain('סלאח');
    expect(alpha?.rasaps.flatMap((r) => r.holdings).find((h) => h.itemName === 'E2E צרפ')?.lineNotes).toBe('נלקח על ידי הסמל');
  });

  it('are counted in the מסכם, so מנופק includes what the רס"פים hold', async () => {
    const summary = (await request(app.getHttpServer()).get('/api/quartermaster/summary').set('Cookie', jars.admin as string).expect(200)).body as {
      rows: { name: string; heldQty: number; byCompany: Record<string, number> }[];
    };
    const tool = summary.rows.find((r) => r.name === 'E2E צרפ');
    expect(tool?.heldQty).toBe(30 + 5 + 40);
    expect(Object.keys(tool?.byCompany ?? {})).toHaveLength(3);
  });

  it('reuse the stand-ins on the next run, never making a second one', async () => {
    const again = await commit('admin', await blocksWorkbook(BLOCKS), '&createMissing=true').expect(201);
    expect(again.body.result).toMatchObject({ companiesCreated: 0, soldiersCreated: 0, forms: 0, rasapsSet: 0 });
    const n = await ownerQuery<{ n: string }>(`SELECT count(*)::text AS n FROM soldiers WHERE battalion_id = '${B}' AND (last_name = '(רס"פ זמני)' OR first_name = 'רס"פ')`);
    expect(n[0]?.n).toBe('3');
  });

  it('are named by an admin in the roster afterwards: once renamed, the file finds the real soldier by name', async () => {
    await ownerExec(`UPDATE soldiers SET first_name = 'סלאח', last_name = 'כהן' WHERE battalion_id = '${B}' AND first_name = 'סלאח' AND last_name = '(רס"פ זמני)'`);
    const again = await commit('admin', await blocksWorkbook(BLOCKS), '&createMissing=true').expect(201);
    expect(again.body.result).toMatchObject({ soldiersCreated: 0 });
  });
});

describe('soldiers of a company tab who are not in the app', () => {
  /** A company tab with a stranger who holds equipment, and one the app has. */
  async function withStrangers(rows: (string | number | null)[][]): Promise<Buffer> {
    return workbook({ soldiers: [['דנה', '9101', null, null, 2, 1], ...rows], rasaps: [] });
  }
  const STRANGERS: (string | number | null)[][] = [
    ['שלמה אברמס', '8501006', '052-1112222', null, 3, null],
    ['איתי דה רוס', '8501007', null, null, 1, 1],
  ];

  it('are left out, and reported, unless asked for', async () => {
    const res = await previewWith('admin', await withStrangers(STRANGERS), 'createMissing=true&createSoldiers=false').expect(201);
    expect(res.body.plan.totals).toMatchObject({ soldiersCreated: 0, soldiersUnmatched: 2 });
  });

  it('are previewed with what would be created, and nothing is saved by the preview', async () => {
    const before = await counts();
    const res = await previewWith('admin', await withStrangers(STRANGERS), 'createMissing=true&createSoldiers=true').expect(201);
    expect(res.body.plan.totals).toMatchObject({ soldiersCreated: 2, standInsCreated: 0, soldiersUnmatched: 0 });
    expect(res.body.plan.soldiers.filter((s: { create: unknown }) => s.create).map((s: { name: string }) => s.name).sort()).toEqual(['איתי דה רוס', 'שלמה אברמס']);
    expect(await counts()).toEqual(before);
  });

  it('are created from the sheet’s name, number and phone, in their company, and hold what the sheet says', async () => {
    const res = await commit('admin', await withStrangers(STRANGERS), '&createMissing=true&createSoldiers=true').expect(201);
    expect(res.body.result).toMatchObject({ soldiersCreated: 2, standInsCreated: 0 });
    const made = await ownerQuery<{ first_name: string; last_name: string; personal_number: string | null; phone: string | null; company: string; notes: string | null }>(
      `SELECT first_name, last_name, personal_number, phone, company, notes FROM soldiers WHERE battalion_id = '${B}' AND personal_number IN ('8501006', '8501007') ORDER BY personal_number`,
    );
    expect(made).toEqual([
      expect.objectContaining({ first_name: 'שלמה', last_name: 'אברמס', phone: '052-1112222', company: 'A' }),
      expect.objectContaining({ first_name: 'איתי', last_name: 'דה רוס', phone: null, company: 'A' }),
    ]);
    expect(made[0]?.notes).toContain('נוצר בייבוא');
    const held = await ownerQuery<{ n: string }>(`SELECT sum(h.quantity)::text AS n FROM qm_holdings h JOIN soldiers s ON s.id = h.soldier_id WHERE s.personal_number IN ('8501006', '8501007')`);
    expect(held[0]?.n).toBe('5');
  });

  it('are found next time by their number, so a re-run makes none again', async () => {
    const res = await commit('admin', await withStrangers(STRANGERS), '&createMissing=true&createSoldiers=true').expect(201);
    expect(res.body.result).toMatchObject({ soldiersCreated: 0, forms: 0 });
    const n = await ownerQuery<{ n: string }>(`SELECT count(*)::text AS n FROM soldiers WHERE battalion_id = '${B}' AND personal_number IN ('8501006', '8501007')`);
    expect(n[0]?.n).toBe('2');
  });
});
