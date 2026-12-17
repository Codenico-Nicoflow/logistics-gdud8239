/**
 * Armory import from the צלמ sheet: preview shows the change, commit applies exactly that, and a second file with
 * different content syncs the armory to it (credits what vanished, moves a מסד, keeps what the app made itself).
 */
import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { useBodyParsers } from '../src/common/body-parsers';
import { PrismaService } from '../src/prisma/prisma.service';
import { runAsBattalion } from '../src/tenancy/tenant-context';
import { ownerExec, ownerExecUnguarded, ownerQuery } from './owner';

const B = '00000000-0000-4000-8000-0000000c0f51';
const OTHER = '00000000-0000-4000-8000-0000000c0f52';
const PASSWORD = 'e2e-ai-password-123';
const NAMES = { admin: 'e2e_ai_admin', armory: 'e2e_ai_armory' } as const;
type Who = keyof typeof NAMES;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const HEADER = ['סוג', 'מסד', 'שם', 'שם משפחה', ' פלוגה', 'טלפון', 'מ.א.', 'קבלה', 'הערה'];

let app: INestApplication;
let prisma: PrismaService;
const jars: Record<string, string> = {};

const send = (who: Who, file: Buffer, query: string) =>
  request(app.getHttpServer()).post(`/api/armory-import?${query}`).set('Cookie', jars[who] as string).set('Content-Type', XLSX).send(file);

async function workbook(rows: (string | number | null)[][], sheetName = 'צלמ'): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  ws.addRow(HEADER);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const held = (battalion = B) =>
  ownerQuery<{ item: string; serial: string | null; who: string; qty: number; receipt: string | null }>(
    `SELECT i.name AS item, ii.serial, s.first_name AS who, sg.quantity AS qty, sg.receipt_no AS receipt
       FROM signatures sg JOIN items i ON i.id = sg.item_id JOIN soldiers s ON s.id = sg.soldier_id
       LEFT JOIN item_instances ii ON ii.id = sg.item_instance_id
      WHERE sg.battalion_id = '${battalion}' AND sg.returned_at IS NULL ORDER BY i.name, ii.serial, s.first_name`,
  );

async function cleanup(): Promise<void> {
  const ids = `'${B}','${OTHER}'`;
  await ownerExecUnguarded(
    `DELETE FROM movements WHERE battalion_id IN (${ids});
     DELETE FROM ifsun_records WHERE battalion_id IN (${ids});
     DELETE FROM import_issues WHERE battalion_id IN (${ids});
     DELETE FROM intake_records WHERE battalion_id IN (${ids});
     DELETE FROM signatures WHERE battalion_id IN (${ids})`,
  );
  for (const t of ['import_logs', 'snapshots', 'item_instances', 'items', 'soldiers', 'app_settings', 'security_events']) {
    await ownerExec(`DELETE FROM ${t} WHERE battalion_id IN (${ids})`);
  }
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_ai_%'`);
  await ownerExec(`DELETE FROM companies WHERE battalion_id IN (${ids})`);
  await ownerExec(`DELETE FROM battalions WHERE id IN (${ids})`);
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>();
  useBodyParsers(app as NestExpressApplication);
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.init();
  prisma = app.get(PrismaService);
  await cleanup();

  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E ייבוא', 'E2E-AI'), ('${OTHER}', 'E2E אחר', 'E2E-AO')`);
  for (const b of [B, OTHER]) await ownerExec(`INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES (gen_random_uuid()::text, '${b}', 'A', 'פלוגה א', 1)`);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  await runAsBattalion(B, () => prisma.user.create({ data: { username: NAMES.admin, displayName: 'מנהל', passwordHash, battalionId: B, role: 'admin' } }));
  await runAsBattalion(B, () => prisma.user.create({ data: { username: NAMES.armory, displayName: 'לוגיסטיקה', passwordHash, battalionId: B, role: 'logistics' } }));
  for (const [key, username] of Object.entries(NAMES)) {
    const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password: PASSWORD }).expect(200);
    jars[key] = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  }
  await runAsBattalion(B, async () => {
    await prisma.item.create({ data: { name: 'M-4', category: 'WEAPON', isSerialized: true } });
    await prisma.item.create({ data: { name: 'M5', aliases: ['כוונת M5'], category: 'OPTICS', isSerialized: false } });
    await prisma.item.create({ data: { name: 'מחסנית', category: 'GEAR', isSerialized: false } });
    await prisma.soldier.create({ data: { firstName: 'דנה', lastName: 'ייבוא', company: 'A', personalNumber: '7701' } });
    await prisma.soldier.create({ data: { firstName: 'רון', lastName: 'ייבוא', company: 'A', personalNumber: '7702' } });
  });
  // A soldier in another battalion with the same personal number: the import must never see or touch it.
  await runAsBattalion(OTHER, async () => {
    await prisma.item.create({ data: { name: 'M-4', category: 'WEAPON', isSerialized: true } });
    await prisma.soldier.create({ data: { firstName: 'דנה', lastName: 'אחר', company: 'A', personalNumber: '7701' } });
  });
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('armory import sync', () => {
  const first = [
    ['M-4', 111, 'דנה', 'ייבוא', 'א', null, 7701, 70],
    ['M5', null, 'דנה', 'ייבוא', 'א', null, 7701, 70],
    ['M-4', 222, 'רון', 'ייבוא', 'א', null, 7702, 71],
    ['M-4', 333, 'חדש', 'ייבוא', 'א', null, 7703, 72],
    ['M-4', null, 'חדש', 'ייבוא', 'א', null, 7703, 72],
    ['לא קיים', 5, 'רון', 'ייבוא', 'א', null, 7702, null],
  ];

  it('is admin only, and refuses a file that is not a workbook or has no holdings sheet', async () => {
    await send('armory', await workbook(first), '').expect(403);
    await send('admin', Buffer.from('not a zip'), '').expect(400);
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('x').addRow(['a', 'b']);
    await send('admin', Buffer.from(await wb.xlsx.writeBuffer()), '').expect(400);
  });

  it('previews without writing anything', async () => {
    const res = await send('admin', await workbook(first), 'createSoldiers=true').expect(201);
    expect(res.body.plan.totals).toMatchObject({ adds: 5, returns: 0, soldiersNew: 1 });
    expect(res.body.plan.unknownItems).toEqual([{ name: 'לא קיים', rows: 1 }]);
    expect(res.body.fingerprint).toHaveLength(64);
    expect(await held()).toEqual([]);
  });

  it('refuses a commit with no fingerprint or with a stale one', async () => {
    const file = await workbook(first);
    await send('admin', file, 'commit=true&createSoldiers=true').expect(400);
    await send('admin', file, 'commit=true&createSoldiers=true&fingerprint=deadbeef').expect(409);
    expect(await held()).toEqual([]);
  });

  it('commits exactly what was previewed, with movements, flags, receipts and a log', async () => {
    const file = await workbook(first);
    const { body } = await send('admin', file, 'createSoldiers=true').expect(201);
    const res = await send('admin', file, `commit=true&createSoldiers=true&fingerprint=${body.fingerprint}`).expect(201);
    expect(res.body.result).toMatchObject({ added: 5, returned: 0, soldiersCreated: 1, flagged: 1 });

    const rows = await held();
    expect(rows.map((r) => `${r.item}|${r.serial}|${r.who}`)).toEqual(['M-4|111|דנה', 'M-4|222|רון', 'M-4|333|חדש', 'M-4|null|חדש', 'M5|null|דנה']);
    expect(rows.find((r) => r.serial === '111')?.receipt).toBe('70');
    expect(await ownerQuery(`SELECT 1 FROM import_issues WHERE battalion_id = '${B}' AND kind = 'חסר מסד'`)).toHaveLength(1);
    expect(await ownerQuery(`SELECT 1 FROM movements WHERE battalion_id = '${B}' AND notes LIKE 'ייבוא מאקסל%'`)).toHaveLength(5);
    // What a soldier holds is recorded, not stocked: מצבה is untouched, the new מסדים are marked as not counted.
    const qty = async () => (await ownerQuery<{ q: number }>(`SELECT authorized_qty AS q FROM items WHERE battalion_id = '${B}' AND name = 'M-4'`))[0]?.q;
    expect(await qty()).toBe(0);
    const marked = await ownerQuery<{ id: string; stock: boolean }>(`SELECT id, in_stock AS stock FROM item_instances WHERE battalion_id = '${B}' ORDER BY serial`);
    expect(marked.map((m) => m.stock)).toEqual([false, false, false]);

    // An admin counts one of them: מצבה moves by exactly one, once, and back.
    const toggle = (who: Who, inStock: boolean) => request(app.getHttpServer()).patch(`/api/items/instances/${marked[0]?.id}/stock`).set('Cookie', jars[who] as string).send({ inStock });
    await toggle('armory', true).expect(403);
    await toggle('admin', true).expect(200);
    await toggle('admin', true).expect(200);
    expect(await qty()).toBe(1);
    await toggle('admin', false).expect(200);
    expect(await qty()).toBe(0);
    // The other battalion is untouched, though it has a soldier with the same personal number.
    expect(await held(OTHER)).toEqual([]);
    // The row with an item name the catalog lacks is left for דרוש טיפול, with the soldier and serial it came with.
    const left = await ownerQuery<{ detail: string; serial: string }>(`SELECT detail, serial FROM import_issues WHERE battalion_id = '${B}' AND kind = 'פריט לא מזוהה' AND resolved_at IS NULL`);
    expect(left).toHaveLength(1);
    expect(left[0]?.serial).toBe('5');
  });

  it('does nothing when the same file is uploaded again', async () => {
    const file = await workbook(first);
    const res = await send('admin', file, 'createSoldiers=true').expect(201);
    expect(res.body.plan.totals).toMatchObject({ adds: 0, returns: 0, receipts: 0, soldiersChanged: 0 });
    // The same row is still in the file, but it is already on the list: not raised twice.
    expect(res.body.plan.review).toEqual({ total: 1, added: 0, closed: 0 });
  });

  it('syncs to a changed file: credits what vanished, moves a מסד, fixes a receipt, leaves the rest', async () => {
    // Dana lost her M5 and gave 111 to Ron; Ron's 222 is gone; the new soldier's blank-serial M-4 is gone; a receipt changed.
    const second = [
      ['M-4', 111, 'רון', 'ייבוא', 'א', null, 7702, 80],
      ['M-4', 333, 'חדש', 'ייבוא', 'א', null, 7703, 99],
    ];
    const file = await workbook(second);
    await ownerExec(`UPDATE signatures SET signed_at = now() - interval '1 day' WHERE battalion_id = '${B}'`);
    await ownerExec(`UPDATE import_logs SET occurred_at = now() WHERE battalion_id = '${B}'`);
    const { body } = await send('admin', file, 'createSoldiers=true').expect(201);
    expect(body.plan.totals).toMatchObject({ returns: 4, adds: 1, receipts: 1 });
    // Before the commit nothing moved.
    expect((await held()).length).toBe(5);

    const res = await send('admin', file, `commit=true&createSoldiers=true&fingerprint=${body.fingerprint}`).expect(201);
    expect(res.body.result).toMatchObject({ added: 1, returned: 4, receipts: 1 });
    const rows = await held();
    expect(rows.map((r) => `${r.item}|${r.serial}|${r.who}`)).toEqual(['M-4|111|רון', 'M-4|333|חדש']);
    expect(rows.find((r) => r.serial === '333')?.receipt).toBe('99');
    // Credited, not deleted: the history keeps both the issue and the credit.
    expect(await ownerQuery(`SELECT 1 FROM movements WHERE battalion_id = '${B}' AND action = 'זיכוי'`)).toHaveLength(4);
  });

  it('never credits what the app signed after the last import', async () => {
    await runAsBattalion(B, async () => {
      const item = await prisma.item.findFirstOrThrow({ where: { name: 'מחסנית' } });
      const soldier = await prisma.soldier.findFirstOrThrow({ where: { personalNumber: '7701' } });
      const admin = await prisma.user.findFirstOrThrow({ where: { username: NAMES.admin } });
      await prisma.signature.create({ data: { soldierId: soldier.id, itemId: item.id, quantity: 5, signedByUserId: admin.id } });
    });
    const file = await workbook([['M-4', 111, 'רון', 'ייבוא', 'א', null, 7702, 80]]);
    const res = await send('admin', file, 'createSoldiers=true').expect(201);
    // מחסנית is not in this file and was never imported: untouched. 333 left the file: credited.
    expect(res.body.plan.changes.flatMap((c: { returns: { item: string }[] }) => c.returns.map((r) => r.item))).toEqual(['M-4']);
  });
});

describe('a מסד the file lists for two soldiers', () => {
  const rows = [
    ['M-4', 555, 'כפול', 'ראשון', 'א', null, 7801, null],
    ['M-4', 555, 'כפול', 'שני', 'א', null, 7802, null],
    // One soldier with two M-4 and no מסד at all: one open signature of two units, not two signatures.
    ['M-4', null, 'בלי', 'מסד', 'א', null, 7803, null],
    ['M-4', null, 'בלי', 'מסד', 'א', null, 7803, null],
  ];

  it('records each of them as holding the item without the מסד, and leaves a card for who really has it', async () => {
    const file = await workbook(rows);
    const { body } = await send('admin', file, 'createSoldiers=true').expect(201);
    expect(body.plan.totals.adds).toBe(4);
    expect(body.plan.review.total).toBe(2);
    const res = await send('admin', file, `commit=true&createSoldiers=true&fingerprint=${body.fingerprint}`);
    expect([res.status, res.body.message]).toEqual([201, undefined]);

    const held = await ownerQuery<{ who: string; qty: number; serial: string | null; flagged: boolean }>(
      `SELECT s.first_name AS who, sg.quantity AS qty, ii.serial, sg.needs_attention AS flagged
         FROM signatures sg JOIN soldiers s ON s.id = sg.soldier_id LEFT JOIN item_instances ii ON ii.id = sg.item_instance_id
        WHERE sg.battalion_id = '${B}' AND sg.returned_at IS NULL AND s.last_name IN ('ראשון', 'שני', 'מסד') ORDER BY s.last_name, s.first_name`,
    );
    expect(held).toEqual([
      { who: 'בלי', qty: 2, serial: null, flagged: true },
      { who: 'כפול', qty: 1, serial: null, flagged: true },
      { who: 'כפול', qty: 1, serial: null, flagged: true },
    ]);
    expect(await ownerQuery(`SELECT 1 FROM import_issues WHERE battalion_id = '${B}' AND kind = 'מסד כפול' AND resolved_at IS NULL`)).toHaveLength(2);
    expect(await ownerQuery(`SELECT 1 FROM item_instances WHERE battalion_id = '${B}' AND serial = '555'`)).toHaveLength(0);

    // The same file again changes nothing.
    const again = await send('admin', file, 'createSoldiers=true').expect(201);
    expect(again.body.plan.totals).toMatchObject({ adds: 0, returns: 0 });
  });
});

describe('מצבה never moves by itself', () => {
  // A typed number with hardly any מסדים registered under it: exactly what a recount used to overwrite.
  const call = (method: 'post' | 'delete', url: string) => request(app.getHttpServer())[method](`/api${url}`).set('Cookie', jars.admin as string);
  const qty = async () => (await ownerQuery<{ q: number }>(`SELECT authorized_qty AS q FROM items WHERE battalion_id = '${B}' AND name = 'M-4'`))[0]?.q;
  const idOf = async (sql: string): Promise<string> => (await ownerQuery<{ id: string }>(sql))[0]?.id as string;

  it('keeps a typed number through removing an uncounted מסד, and moves by exactly one on deliberate stock actions', async () => {
    await ownerExec(`UPDATE items SET authorized_qty = 45 WHERE battalion_id = '${B}' AND name = 'M-4'`);
    const item = await idOf(`SELECT id FROM items WHERE battalion_id = '${B}' AND name = 'M-4'`);

    const spare = await runAsBattalion(B, () => prisma.itemInstance.create({ data: { itemId: item, serial: 'ONLY-WRITTEN', inStock: false } }));
    await call('delete', `/items/instances/${spare.id}`).expect(200);
    expect(await qty()).toBe(45);

    await call('post', `/items/${item}/instances`).send({ serial: 'NEW-STOCK' }).expect(201);
    expect(await qty()).toBe(46);
    await call('delete', `/items/instances/${await idOf(`SELECT id FROM item_instances WHERE battalion_id = '${B}' AND serial = 'NEW-STOCK'`)}`).expect(200);
    expect(await qty()).toBe(45);

    // An intake sheet listing a מסד that was only written down turns it into stock, once.
    await runAsBattalion(B, () => prisma.itemInstance.create({ data: { itemId: item, serial: 'ARRIVED', inStock: false } }));
    const sheet = { rows: [{ itemId: item, kind: 'serial', serial: 'ARRIVED' }] };
    await call('post', '/intake').send(sheet).expect(201);
    await call('post', '/intake').send(sheet).expect(201);
    expect(await qty()).toBe(46);
  });

  it('does not raise it when a hand ניפוק names a מסד the register has not seen', async () => {
    // An optic, so the ניפוק is not held back by the weapon rules.
    const item = (await runAsBattalion(B, () => prisma.item.create({ data: { name: 'שחמ', category: 'OPTICS', isSerialized: true, authorizedQty: 67 } }))).id;
    const soldierId = await idOf(`SELECT id FROM soldiers WHERE battalion_id = '${B}' AND personal_number = '7701'`);
    const res = await call('post', '/signatures/issue').send({ soldierId, itemId: item, serial: 'NEVER-SEEN' });
    expect([res.status, res.body.message]).toEqual([201, undefined]);
    expect((await ownerQuery<{ q: number }>(`SELECT authorized_qty AS q FROM items WHERE id = '${item}'`))[0]?.q).toBe(67);
    expect(await ownerQuery(`SELECT 1 FROM item_instances WHERE battalion_id = '${B}' AND serial = 'NEVER-SEEN' AND NOT in_stock`)).toHaveLength(1);
  });
});
