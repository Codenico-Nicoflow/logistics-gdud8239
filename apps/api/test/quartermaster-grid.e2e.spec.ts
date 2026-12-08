/**
 * The soldiers-by-equipment grid and the רס"פים. Read-only views of what signed forms put in `qm_holdings`, plus the
 * one thing that is set directly: which soldier is a company's רס"פ. Runs in a battalion of its own.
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

const B = '00000000-0000-4000-8000-0000000c0c01';
const OTHER = '00000000-0000-4000-8000-0000000c0c02';
const PASSWORD = 'e2e-qg-password-123';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const NAMES = { qm: 'e2e_qg_staff', armory: 'e2e_qg_armory', other: 'e2e_qg_other' } as const;

let app: INestApplication;
let prisma: PrismaService;
const jars: Record<string, string> = {};
const s: Record<'dana' | 'ron' | 'gal' | 'idle' | 'gone' | 'bravo' | 'foreign', string> = { dana: '', ron: '', gal: '', idle: '', gone: '', bravo: '', foreign: '' };
const item: Record<'vest' | 'helmet' | 'table' | 'old', string> = { vest: '', helmet: '', table: '', old: '' };

type Who = keyof typeof NAMES;
const api = (method: 'get' | 'post' | 'put', url: string, who: Who) => request(app.getHttpServer())[method](`/api/quartermaster${url}`).set('Cookie', jars[who] as string);
const sign = (soldierId: string, lines: { itemId: string; quantity: number; lineNotes?: string }[]) =>
  api('post', '/forms', 'qm').send({ soldierId, lines, signatureImage: PNG }).expect(201);

async function cleanup(): Promise<void> {
  const ids = `'${B}','${OTHER}'`;
  await ownerExecUnguarded(
    `DELETE FROM qm_movements WHERE battalion_id IN (${ids});
     DELETE FROM qm_form_lines WHERE battalion_id IN (${ids});
     DELETE FROM qm_forms WHERE battalion_id IN (${ids})`,
  );
  for (const t of ['qm_company_rasaps', 'qm_holdings', 'qm_form_counters', 'qm_items', 'soldier_enlistments', 'service_periods', 'soldiers', 'app_settings', 'security_events']) {
    await ownerExec(`DELETE FROM ${t} WHERE battalion_id IN (${ids})`);
  }
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_qg_%'`);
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

  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E טבלה', 'E2E-QG'), ('${OTHER}', 'E2E אחר', 'E2E-QH')`);
  await ownerExec(
    `INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES
       (gen_random_uuid()::text, '${B}', 'A', 'פלוגה א', 1), (gen_random_uuid()::text, '${B}', 'B', 'פלוגה ב', 2), (gen_random_uuid()::text, '${OTHER}', 'A', 'פלוגה א', 1)`,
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
  const person = (battalionId: string, firstName: string, company: string, isActive = true) =>
    runAsBattalion(battalionId, () => prisma.soldier.create({ data: { firstName, lastName: 'E2E-טבלה', company, isActive, personalNumber: `88${++n}`, phone: `050${n}` } }));
  s.dana = (await person(B, 'דנה', 'A')).id;
  s.ron = (await person(B, 'רון', 'A')).id;
  s.gal = (await person(B, 'גל', 'A')).id;
  s.idle = (await person(B, 'עדי', 'A')).id;
  s.gone = (await person(B, 'שחרר', 'A', false)).id;
  s.bravo = (await person(B, 'בני', 'B')).id;
  s.foreign = (await person(OTHER, 'זר', 'A')).id;
  await enlistEveryone(prisma, B);

  // Catalog edits are admin-only, so the fixtures go in directly.
  const create = (name: string, showInGrid: boolean) =>
    runAsBattalion(B, () => prisma.qmItem.create({ data: { name, showInGrid, stockQty: 20 } })).then((i) => i.id);
  item.vest = await create('E2E ווסט', true);
  item.helmet = await create('E2E קסדה', true);
  item.table = await create('E2E שולחן', false);
  item.old = await create('E2E ישן', true);

  await sign(s.dana, [{ itemId: item.vest, quantity: 1 }, { itemId: item.helmet, quantity: 2 }]);
  await sign(s.ron, [{ itemId: item.vest, quantity: 1 }, { itemId: item.table, quantity: 3, lineNotes: 'נלקח על ידי הסמל' }, { itemId: item.old, quantity: 1 }]);
  await sign(s.bravo, [{ itemId: item.vest, quantity: 5 }]);
  // His equipment is still out although he is no longer active.
  await runAsBattalion(B, () => prisma.soldier.update({ where: { id: s.gone }, data: { isActive: true } }));
  await sign(s.gone, [{ itemId: item.helmet, quantity: 1 }]);
  await runAsBattalion(B, () => prisma.soldier.update({ where: { id: s.gone }, data: { isActive: false } }));
  await runAsBattalion(B, () => prisma.qmItem.update({ where: { id: item.old }, data: { isActive: false } }));
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

type Grid = {
  items: { id: string; name: string }[];
  soldiers: { id: string; firstName: string; isRasap: boolean; isActive: boolean; cells: Record<string, number>; others: Record<string, number>; hiddenKinds: number }[];
  otherItems: { id: string; name: string }[];
  totals: Record<string, number>;
};
const gridOf = async (company: string, who: Who = 'qm') => (await api('get', `/grid?company=${company}`, who).expect(200)).body as Grid;

describe('the grid', () => {
  it('has a column per item that is marked for the grid and none for the others', async () => {
    const g = await gridOf('A');
    expect(g.items.map((i) => i.id)).toEqual(expect.arrayContaining([item.vest, item.helmet]));
    expect(g.items.map((i) => i.id)).not.toContain(item.table);
  });

  it('keeps a deactivated item’s column while someone in the company still holds it', async () => {
    expect((await gridOf('A')).items.map((i) => i.id)).toContain(item.old);
    expect((await gridOf('B')).items.map((i) => i.id)).not.toContain(item.old);
  });

  it('fills each soldier’s cells from his holdings and totals the company', async () => {
    const g = await gridOf('A');
    const dana = g.soldiers.find((x) => x.id === s.dana);
    expect(dana?.cells).toEqual({ [item.vest]: 1, [item.helmet]: 2 });
    expect(g.totals[item.vest]).toBe(2);
    expect(g.totals[item.helmet]).toBe(3);
  });

  it('says how many of the things a soldier holds have no column, so nothing he holds is hidden', async () => {
    const ron = (await gridOf('A')).soldiers.find((x) => x.id === s.ron);
    expect(ron?.cells[item.table]).toBeUndefined();
    expect(ron?.hiddenKinds).toBe(1);
  });

  it('still lets the holders filter find what has no column: the quantity and the item are listed', async () => {
    const g = await gridOf('A');
    expect(g.soldiers.find((x) => x.id === s.ron)?.others).toEqual({ [item.table]: expect.any(Number) });
    expect(g.otherItems.map((i) => i.id)).toEqual([item.table]);
  });

  it('lists a soldier who holds nothing, and one no longer active only while he still holds something', async () => {
    const ids = (await gridOf('A')).soldiers.map((x) => x.id);
    expect(ids).toContain(s.idle);
    expect(ids).toContain(s.gone);
    const left = await runAsBattalion(B, () => prisma.soldier.create({ data: { firstName: 'עזב', lastName: 'E2E-טבלה', company: 'A', isActive: false } }));
    expect((await gridOf('A')).soldiers.map((x) => x.id)).not.toContain(left.id);
  });

  it('keeps each company to its own soldiers, and an unknown company is not found', async () => {
    const b = await gridOf('B');
    expect(b.soldiers.map((x) => x.id)).toEqual([s.bravo]);
    expect(b.totals[item.vest]).toBe(5);
    await api('get', '/grid?company=ZZ', 'qm').expect(404);
  });

  it('with no company it is the whole battalion: every company\'s soldiers, each saying which, and the totals across all', async () => {
    const all = (await api('get', '/grid', 'qm').expect(200)).body as Grid & { soldiers: { company: string }[] };
    const a = await gridOf('A');
    const b = await gridOf('B');
    expect(all.soldiers.map((x) => x.id).sort()).toEqual([...a.soldiers, ...b.soldiers].map((x) => x.id).sort());
    expect(all.soldiers.find((x) => x.id === s.bravo)?.company).toBe('B');
    expect(all.totals[item.vest]).toBe((a.totals[item.vest] ?? 0) + (b.totals[item.vest] ?? 0));
    expect((await api('get', '/grid?company=', 'qm').expect(200)).body.soldiers.length).toBe(all.soldiers.length);
  });

  it('is refused to an armory-only user, and another battalion never sees these soldiers', async () => {
    await api('get', '/grid?company=A', 'armory').expect(403);
    expect((await gridOf('A', 'other')).soldiers.map((x) => x.id)).toEqual([s.foreign]);
  });
});

describe('the רס"פים', () => {
  type Block = { company: string; rasaps: { soldier: { id: string }; receiptNo: string | null; latestForm: { id: string; formNo: number } | null; holdings: { itemName: string; quantity: number; lineNotes: string | null }[]; totalUnits: number }[]; totalUnits: number };
  const list = async (): Promise<Block[]> => (await api('get', '/rasaps', 'qm').expect(200)).body as Block[];
  const add = (company: string, soldierId: string, who: Who = 'qm') => api('post', `/rasaps/${company}`, who).send({ soldierId });
  const remove = (company: string, soldierId: string, who: Who = 'qm') => request(app.getHttpServer()).delete(`/api/quartermaster/rasaps/${company}/${soldierId}`).set('Cookie', jars[who] as string);

  it('start with no one named, listing every active company', async () => {
    const blocks = await list();
    expect(blocks.map((c) => c.company)).toEqual(['A', 'B']);
    expect(blocks.every((c) => c.rasaps.length === 0 && c.totalUnits === 0)).toBe(true);
  });

  it('names a soldier of the company and shows everything he holds, with each line’s note', async () => {
    await add('A', s.ron).expect(201);
    const a = (await list()).find((c) => c.company === 'A');
    expect(a?.rasaps.map((r) => r.soldier.id)).toEqual([s.ron]);
    expect(a?.rasaps[0]?.holdings.find((h) => h.itemName === 'E2E שולחן')).toMatchObject({ quantity: 3, lineNotes: 'נלקח על ידי הסמל' });
    expect(a?.rasaps[0]?.totalUnits).toBe(5);
    expect((await gridOf('A')).soldiers.find((x) => x.id === s.ron)?.isRasap).toBe(true);
  });

  it('puts each רס"פ’s receipt number and latest form at hand, from his form or else his armory note', async () => {
    const ron = (await list()).find((c) => c.company === 'A')?.rasaps.find((r) => r.soldier.id === s.ron);
    expect(ron?.latestForm?.formNo).toBeGreaterThan(0);
    expect(ron?.receiptNo).toBeNull();
    await runAsBattalion(B, () => prisma.soldier.update({ where: { id: s.ron }, data: { receiptNo: 'R-77' } }));
    expect((await list()).find((c) => c.company === 'A')?.rasaps.find((r) => r.soldier.id === s.ron)?.receiptNo).toBe('R-77');
  });

  it('allows several in one company, each with his own equipment, and marks them all in the grid', async () => {
    await add('A', s.dana).expect(201);
    const a = (await list()).find((c) => c.company === 'A');
    expect(a?.rasaps.map((r) => r.soldier.id).sort()).toEqual([s.dana, s.ron].sort());
    expect(a?.totalUnits).toBe(5 + 3);
    expect((await gridOf('A')).soldiers.filter((x) => x.isRasap).map((x) => x.id).sort()).toEqual([s.dana, s.ron].sort());
  });

  it('naming the same soldier again changes nothing', async () => {
    await add('A', s.dana).expect(201);
    expect((await list()).find((c) => c.company === 'A')?.rasaps).toHaveLength(2);
  });

  it('takes one off without touching the other or his equipment', async () => {
    await remove('A', s.dana).expect(200);
    const a = (await list()).find((c) => c.company === 'A');
    expect(a?.rasaps.map((r) => r.soldier.id)).toEqual([s.ron]);
    await api('get', '/forms?soldierId=' + s.dana, 'qm').expect(200);
    const held = await gridOf('A');
    expect(held.soldiers.find((x) => x.id === s.dana)?.cells).toBeTruthy();
    await remove('A', s.ron).expect(200);
    expect((await gridOf('A')).soldiers.some((x) => x.isRasap)).toBe(false);
  });

  it('refuses a soldier of another company, an inactive or unknown one, an invalid id and an unknown company', async () => {
    await add('A', s.bravo).expect(400);
    await add('A', s.gone).expect(400);
    await add('A', '00000000-0000-4000-8000-000000000999').expect(404);
    await api('post', '/rasaps/A', 'qm').send({ soldierId: 'nope' }).expect(400);
    await api('post', '/rasaps/A', 'qm').send({}).expect(400);
    await add('ZZ', s.dana).expect(404);
    await remove('ZZ', s.dana).expect(404);
    await request(app.getHttpServer()).delete(`/api/quartermaster/rasaps/A/nope`).set('Cookie', jars.qm as string).expect(400);
  });

  it('is refused to an armory-only user, and another battalion cannot name a soldier of this one', async () => {
    await add('A', s.dana, 'armory').expect(403);
    await remove('A', s.dana, 'armory').expect(403);
    await add('A', s.dana, 'other').expect(404);
  });
});
