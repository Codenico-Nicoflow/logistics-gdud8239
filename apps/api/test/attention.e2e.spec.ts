/**
 * דרוש טיפול: the list is live where it can be (a serial-type item with no מסד, a soldier with no מ.א.) and stored where
 * a file could not decide (a row with no item type, a מסד listed for two soldiers). Each item has the action that settles it.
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

const B = '00000000-0000-4000-8000-0000000c0f81';
const OTHER = '00000000-0000-4000-8000-0000000c0f82';
const PASSWORD = 'e2e-at-password-123';
const NAMES = { admin: 'e2e_at_admin', armory: 'e2e_at_armory', viewer: 'e2e_at_viewer' } as const;
type Who = keyof typeof NAMES;

let app: INestApplication;
let prisma: PrismaService;
const jars: Record<string, string> = {};
const id: Record<string, string> = {};
const as = (who: Who) => ({
  get: (url: string) => request(app.getHttpServer()).get(`/api${url}`).set('Cookie', jars[who] as string),
  post: (url: string) => request(app.getHttpServer()).post(`/api${url}`).set('Cookie', jars[who] as string),
});
const list = async () => (await as('admin').get('/attention').expect(200)).body;

async function cleanup(): Promise<void> {
  const ids = `'${B}','${OTHER}'`;
  await ownerExecUnguarded(`DELETE FROM movements WHERE battalion_id IN (${ids}); DELETE FROM import_issues WHERE battalion_id IN (${ids}); DELETE FROM signatures WHERE battalion_id IN (${ids})`);
  for (const t of ['item_instances', 'items', 'soldiers', 'app_settings', 'security_events']) await ownerExec(`DELETE FROM ${t} WHERE battalion_id IN (${ids})`);
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_at_%'`);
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

  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E טיפול', 'E2E-AT'), ('${OTHER}', 'E2E אחר', 'E2E-AU')`);
  for (const b of [B, OTHER]) await ownerExec(`INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES (gen_random_uuid()::text, '${b}', 'A', 'פלוגה א', 1)`);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const roles = { admin: 'admin', armory: 'logistics', viewer: 'viewer' } as const;
  for (const [key, username] of Object.entries(NAMES)) {
    const user = await runAsBattalion(B, () => prisma.user.create({ data: { username, displayName: key, passwordHash, battalionId: B, role: roles[key as Who] } }));
    id[`user-${key}`] = user.id;
    const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password: PASSWORD }).expect(200);
    jars[key] = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  }
  await runAsBattalion(B, async () => {
    id.m4 = (await prisma.item.create({ data: { name: 'M-4', category: 'WEAPON', isSerialized: true } })).id;
    id.shacham = (await prisma.item.create({ data: { name: 'שחמ', category: 'OPTICS', isSerialized: true } })).id;
    id.negev = (await prisma.item.create({ data: { name: 'נגב', category: 'WEAPON', isSerialized: true } })).id;
    id.zeevon = (await prisma.item.create({ data: { name: 'זאבון', category: 'OPTICS', isSerialized: false } })).id;
    id.dana = (await prisma.soldier.create({ data: { firstName: 'דנה', lastName: 'טיפול', company: 'A', personalNumber: '9001' } })).id;
    id.ron = (await prisma.soldier.create({ data: { firstName: 'רון', lastName: 'טיפול', company: 'A', personalNumber: '9002' } })).id;
    id.nonum = (await prisma.soldier.create({ data: { firstName: 'בלי', lastName: 'מספר', company: 'A' } })).id;
    const sign = (soldierId: string, itemId: string, extra: object = {}) =>
      prisma.signature.create({ data: { soldierId, itemId, quantity: 1, signedByUserId: id['user-admin'] as string, ...extra } });
    // Needs a מסד: a serial-type item signed with none. The זאבון is optional-serial, so it is not on the list.
    id.sigNoSerial = (await sign(id.dana as string, id.m4 as string, { needsAttention: true })).id;
    await sign(id.dana as string, id.zeevon as string);
    // Stored by an import: a row with no item type, and a מסד listed for two soldiers.
    const issue = (data: object) => prisma.importIssue.create({ data: { rowNumber: 1, rawRow: '', detail: '', ...data } as never });
    id.blank = (await issue({ kind: 'UNKNOWN_ITEM', rowNumber: 25, rawRow: ' | 4133 | רון טיפול | א', detail: 'עמודת "סוג" ריקה, מסד 4133', soldierId: id.ron, serial: '4133', receiptNo: '255' })).id;
    id.blank2 = (await issue({ kind: 'UNKNOWN_ITEM', rowNumber: 26, rawRow: ' |  | רון טיפול | א', detail: 'עמודת "סוג" ריקה', soldierId: id.ron })).id;
    id.c1 = (await issue({ kind: 'DUPLICATE_SERIAL', rowNumber: 30, rawRow: 'נגב | 777 | דנה טיפול | א', detail: 'כפול', soldierId: id.dana, itemId: id.negev, serial: '777' })).id;
    id.c2 = (await issue({ kind: 'DUPLICATE_SERIAL', rowNumber: 31, rawRow: 'נגב | 777 | רון טיפול | א', detail: 'כפול', soldierId: id.ron, itemId: id.negev, serial: '777' })).id;
  });
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('דרוש טיפול', () => {
  it('lists the four kinds with counts, and a viewer cannot see it', async () => {
    const body = await list();
    expect(body.counts).toEqual({ missingSerial: 1, stockGap: 0, needsItem: 2, serialConflict: 1, missingPersonalNumber: 1, total: 5 });
    expect(body.missingSerial[0]).toMatchObject({ signatureId: id.sigNoSerial, item: { name: 'M-4' }, soldier: { name: 'דנה טיפול' } });
    expect(body.serialConflicts[0]).toMatchObject({ itemName: 'נגב', serial: '777' });
    expect(body.serialConflicts[0].claimants.map((c: { soldier: { name: string } }) => c.soldier.name).sort()).toEqual(['דנה טיפול', 'רון טיפול']);
    expect(body.missingPersonalNumber[0].soldier.name).toBe('בלי מספר');
    await as('viewer').get('/attention').expect(403);
  });

  it('adds a missing מסד to the signed item, once, and the item leaves the list', async () => {
    await as('armory').post('/attention/serial').send({ signatureId: id.sigNoSerial, serial: ' 1234 ' }).expect(201);
    const sig = await ownerQuery<{ serial: string; needs: boolean }>(
      `SELECT ii.serial, sg.needs_attention AS needs FROM signatures sg JOIN item_instances ii ON ii.id = sg.item_instance_id WHERE sg.id = '${id.sigNoSerial}'`,
    );
    expect(sig).toEqual([{ serial: '1234', needs: false }]);
    // Typing the מסד records what he holds; it is not new stock.
    expect(await ownerQuery(`SELECT 1 FROM item_instances WHERE battalion_id = '${B}' AND serial = '1234' AND NOT in_stock`)).toHaveLength(1);
    expect((await ownerQuery<{ q: number }>(`SELECT authorized_qty AS q FROM items WHERE id = '${id.m4}'`))[0]?.q).toBe(0);
    expect((await list()).counts.missingSerial).toBe(0);
    await as('armory').post('/attention/serial').send({ signatureId: id.sigNoSerial, serial: '9999' }).expect(409);
  });

  it('refuses a מסד another soldier already holds, naming him', async () => {
    const extra = await runAsBattalion(B, () => prisma.signature.create({ data: { soldierId: id.ron as string, itemId: id.shacham as string, quantity: 1, signedByUserId: id['user-admin'] as string, needsAttention: true } }));
    const res = await as('armory').post('/attention/serial').send({ signatureId: extra.id, serial: '1234' });
    // 1234 belongs to the M-4, a different item: the same number on an שחמ is fine.
    expect(res.status).toBe(201);
    const other = await runAsBattalion(B, () => prisma.signature.create({ data: { soldierId: id.dana as string, itemId: id.shacham as string, quantity: 1, signedByUserId: id['user-admin'] as string, needsAttention: true } }));
    const clash = await as('armory').post('/attention/serial').send({ signatureId: other.id, serial: '1234' }).expect(409);
    expect(clash.body.message).toContain('רון טיפול');
  });

  it('gives a row with no item type to the soldier, with the serial and receipt it came with', async () => {
    await as('armory').post(`/attention/issues/${id.blank}/assign`).send({ itemId: id.m4 }).expect(201);
    const rows = await ownerQuery<{ serial: string; receipt: string | null; who: string }>(
      `SELECT ii.serial, sg.receipt_no AS receipt, s.first_name AS who FROM signatures sg JOIN item_instances ii ON ii.id = sg.item_instance_id JOIN soldiers s ON s.id = sg.soldier_id WHERE ii.serial = '4133' AND sg.returned_at IS NULL`,
    );
    expect(rows).toEqual([{ serial: '4133', receipt: '255', who: 'רון' }]);
    expect(await ownerQuery(`SELECT 1 FROM movements WHERE battalion_id = '${B}' AND serial_snapshot = '4133' AND notes = 'טיפול בדרוש טיפול'`)).toHaveLength(1);
    await as('armory').post(`/attention/issues/${id.blank}/assign`).send({ itemId: id.m4 }).expect(404);
  });

  it('signs a serial-type item with no מסד as a flagged unit that then needs a מסד', async () => {
    await as('armory').post(`/attention/issues/${id.blank2}/assign`).send({ itemId: id.negev }).expect(201);
    const body = await list();
    expect(body.missingSerial.map((m: { item: { name: string }; soldier: { name: string } }) => `${m.item.name}|${m.soldier.name}`)).toContain('נגב|רון טיפול');
  });

  it('settles a doubled מסד: the chosen soldier gets it, both rows close, and a stranger is refused', async () => {
    await as('armory').post('/attention/conflicts/resolve').send({ itemId: id.negev, serial: '777', soldierId: id.nonum }).expect(400);
    await as('armory').post('/attention/conflicts/resolve').send({ itemId: id.negev, serial: '777', soldierId: id.dana }).expect(201);
    const holder = await ownerQuery<{ who: string }>(`SELECT s.first_name AS who FROM signatures sg JOIN item_instances ii ON ii.id = sg.item_instance_id JOIN soldiers s ON s.id = sg.soldier_id WHERE ii.serial = '777' AND sg.returned_at IS NULL`);
    expect(holder).toEqual([{ who: 'דנה' }]);
    expect((await list()).counts.serialConflict).toBe(0);
    const closed = await ownerQuery<{ resolution: string }>(`SELECT resolution FROM import_issues WHERE id IN ('${id.c1}','${id.c2}')`);
    expect(closed.every((c) => c.resolution === 'נרשם על דנה טיפול')).toBe(true);
  });

  it('gives a doubled מסד to the chosen soldier\'s unit that has none, and leaves the other soldier\'s unit as it is', async () => {
    const [a, b, itemId] = await runAsBattalion(B, async () => {
      const item = await prisma.item.create({ data: { name: 'מאג', category: 'WEAPON', isSerialized: true } });
      const sign = (soldierId: string) => prisma.signature.create({ data: { soldierId, itemId: item.id, quantity: 1, needsAttention: true, signedByUserId: id['user-admin'] as string } });
      for (const [rowNumber, who, name] of [[60, id.dana, 'דנה'], [61, id.ron, 'רון']] as const) {
        await prisma.importIssue.create({ data: { kind: 'DUPLICATE_SERIAL', rowNumber, rawRow: `מאג | 999 | ${name} טיפול | א`, detail: 'כפול', soldierId: who, itemId: item.id, serial: '999' } });
      }
      return [await sign(id.dana as string), await sign(id.ron as string), item.id] as const;
    });
    await as('armory').post('/attention/conflicts/resolve').send({ itemId, serial: '999', soldierId: id.ron }).expect(201);
    const rows = await ownerQuery<{ id: string; serial: string | null }>(`SELECT sg.id, ii.serial FROM signatures sg LEFT JOIN item_instances ii ON ii.id = sg.item_instance_id WHERE sg.id IN ('${a.id}','${b.id}')`);
    expect(rows.find((r) => r.id === b.id)?.serial).toBe('999');
    expect(rows.find((r) => r.id === a.id)?.serial).toBeNull();
    // No second signature was issued: Ron's existing unit got the מסד, Dana's still waits for one.
    expect(await ownerQuery(`SELECT 1 FROM signatures WHERE battalion_id = '${B}' AND item_id = '${itemId}' AND returned_at IS NULL`)).toHaveLength(2);
    expect((await list()).missingSerial.some((m: { signatureId: string }) => m.signatureId === a.id)).toBe(true);
  });

  it('adds a מסד to one unit of a signature of several units, leaving the rest waiting', async () => {
    const sig = await runAsBattalion(B, async () => {
      const item = await prisma.item.create({ data: { name: 'ציין', category: 'OPTICS', isSerialized: true } });
      return prisma.signature.create({ data: { soldierId: id.dana as string, itemId: item.id, quantity: 3, needsAttention: true, signedByUserId: id['user-admin'] as string } });
    });
    await as('armory').post('/attention/serial').send({ signatureId: sig.id, serial: 'Z-1' }).expect(201);
    const rows = await ownerQuery<{ quantity: number; serial: string | null }>(`SELECT sg.quantity, ii.serial FROM signatures sg LEFT JOIN item_instances ii ON ii.id = sg.item_instance_id WHERE sg.item_id = '${sig.itemId}' AND sg.returned_at IS NULL ORDER BY sg.quantity`);
    expect(rows).toEqual([{ quantity: 1, serial: 'Z-1' }, { quantity: 2, serial: null }]);
  });

  it('can leave a doubled מסד with nobody, and can dismiss a row', async () => {
    await runAsBattalion(B, () => prisma.importIssue.create({ data: { kind: 'DUPLICATE_SERIAL', rowNumber: 40, rawRow: 'נגב | 888 | דנה טיפול | א', detail: 'כפול', soldierId: id.dana, itemId: id.negev, serial: '888' } }));
    await as('armory').post('/attention/conflicts/resolve').send({ itemId: id.negev, serial: '888' }).expect(201);
    expect(await ownerQuery(`SELECT 1 FROM item_instances WHERE serial = '888'`)).toHaveLength(0);

    const row = await runAsBattalion(B, () => prisma.importIssue.create({ data: { kind: 'UNKNOWN_ITEM', rowNumber: 50, rawRow: ' |  | דנה טיפול | א', detail: 'ריק', soldierId: id.dana } }));
    await as('armory').post(`/attention/issues/${row.id}/dismiss`).send({ note: 'שורה ריקה' }).expect(201);
    const done = await ownerQuery<{ resolution: string }>(`SELECT resolution FROM import_issues WHERE id = '${row.id}'`);
    expect(done[0]?.resolution).toBe('בוטל: שורה ריקה');
    await as('armory').post(`/attention/issues/${row.id}/dismiss`).send({}).expect(404);
  });

  it('records each fix in the security log', async () => {
    const events = await ownerQuery(`SELECT 1 FROM security_events WHERE battalion_id = '${B}' AND type = 'ARMORY_ATTENTION_FIX'`);
    expect(events.length).toBeGreaterThanOrEqual(5);
  });
});

describe('מצבה typed ahead of its מסדים', () => {
  const gapOf = async (itemId: string) => ((await list()).stockGaps as { itemId: string; authorized: number; counted: number; uncounted: number }[]).find((g) => g.itemId === itemId);
  const qty = async (itemId: string) => (await ownerQuery<{ q: number }>(`SELECT authorized_qty AS q FROM items WHERE id = '${itemId}'`))[0]?.q;

  it('lets an admin raise a serial item\'s number, lists the gap, and closes it without moving the number again', async () => {
    const item = await runAsBattalion(B, () => prisma.item.create({ data: { name: 'עכבר', category: 'OPTICS', isSerialized: true } }));
    const patch = (who: Who, authorizedQty: number) => request(app.getHttpServer()).patch(`/api/items/${item.id}`).set('Cookie', jars[who] as string).send({ authorizedQty });
    await patch('armory', 3).expect(403);
    await patch('admin', 3).expect(200);
    expect(await gapOf(item.id)).toMatchObject({ authorized: 3, counted: 0, uncounted: 0 });

    // A מסד a soldier already holds, written down but not counted.
    await runAsBattalion(B, () => prisma.itemInstance.create({ data: { itemId: item.id, serial: 'HELD', inStock: false } }));
    const counted = await as('armory').post('/attention/stock/count-registered').send({ itemId: item.id }).expect(201);
    expect(counted.body.counted).toBe(1);
    await as('armory').post('/attention/stock/serial').send({ itemId: item.id, serial: 'NEW-1' }).expect(201);
    await as('armory').post('/attention/stock/serial').send({ itemId: item.id, serial: 'NEW-1' }).expect(409);
    expect(await qty(item.id)).toBe(3);
    expect(await gapOf(item.id)).toMatchObject({ authorized: 3, counted: 2 });

    // The rest is not going to be found: only an admin changes the number.
    await as('armory').post('/attention/stock/align').send({ itemId: item.id }).expect(403);
    await as('admin').post('/attention/stock/align').send({ itemId: item.id }).expect(201);
    expect(await qty(item.id)).toBe(2);
    expect(await gapOf(item.id)).toBeUndefined();
    await as('armory').post('/attention/stock/serial').send({ itemId: item.id, serial: 'NEW-2' }).expect(409);
  });
});
