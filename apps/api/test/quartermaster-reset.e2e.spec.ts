/**
 * Starting the אפסנאות over. It erases this battalion's אפסנאות and nothing else, only an admin can, only with the typed
 * phrase, and the append-only guards still refuse everything else before and after (including a forged flag).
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

const B = '00000000-0000-4000-8000-0000000c1101';
const OTHER = '00000000-0000-4000-8000-0000000c1102';
const PASSWORD = 'e2e-qr-password-123';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const PHRASE = 'מחק הכל';
const NAMES = { admin: 'e2e_qr_admin', qm: 'e2e_qr_staff', other: 'e2e_qr_other' } as const;

let app: INestApplication;
let prisma: PrismaService;
const jars: Record<string, string> = {};
const soldier = { a: '', x: '' };

type Who = keyof typeof NAMES;
const call = (method: 'get' | 'post', url: string, who: Who) => request(app.getHttpServer())[method](`/api/quartermaster${url}`).set('Cookie', jars[who] as string);

async function cleanup(): Promise<void> {
  const ids = `'${B}','${OTHER}'`;
  await ownerExecUnguarded(
    `DELETE FROM qm_count_lines WHERE battalion_id IN (${ids});
     DELETE FROM qm_counts WHERE battalion_id IN (${ids});
     DELETE FROM qm_movements WHERE battalion_id IN (${ids});
     DELETE FROM qm_form_lines WHERE battalion_id IN (${ids});
     UPDATE qm_forms SET supersedes_form_id = NULL WHERE battalion_id IN (${ids});
     DELETE FROM qm_forms WHERE battalion_id IN (${ids})`,
  );
  for (const t of ['qm_company_rasaps', 'qm_holdings', 'qm_form_counters', 'qm_items', 'soldier_enlistments', 'service_periods', 'soldiers', 'app_settings', 'security_events']) {
    await ownerExec(`DELETE FROM ${t} WHERE battalion_id IN (${ids})`);
  }
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_qr_%'`);
  await ownerExec(`DELETE FROM companies WHERE battalion_id IN (${ids})`);
  await ownerExec(`DELETE FROM battalions WHERE id IN (${ids})`);
}

/** Everything אפסנאות holds for a battalion, as counts, straight from the database. */
const held = async (battalion: string) =>
  (
    await ownerQuery<Record<string, string>>(
      `SELECT (SELECT count(*) FROM qm_items WHERE battalion_id = '${battalion}')::text AS items,
              (SELECT count(*) FROM qm_forms WHERE battalion_id = '${battalion}')::text AS forms,
              (SELECT count(*) FROM qm_form_lines WHERE battalion_id = '${battalion}')::text AS lines,
              (SELECT count(*) FROM qm_movements WHERE battalion_id = '${battalion}')::text AS movements,
              (SELECT count(*) FROM qm_counts WHERE battalion_id = '${battalion}')::text AS counts,
              (SELECT count(*) FROM qm_count_lines WHERE battalion_id = '${battalion}')::text AS count_lines,
              (SELECT count(*) FROM qm_holdings WHERE battalion_id = '${battalion}')::text AS holdings,
              (SELECT count(*) FROM qm_company_rasaps WHERE battalion_id = '${battalion}')::text AS rasaps,
              (SELECT count(*) FROM qm_form_counters WHERE battalion_id = '${battalion}')::text AS counters`,
    )
  )[0] as Record<string, string>;

async function fill(who: Who, soldierId: string, name: string): Promise<void> {
  const item = (await call('post', '/items', who).send({ name, openingQty: 10 }).expect(201)).body.id as string;
  await call('post', '/forms', who).send({ soldierId, signatureImage: PNG, lines: [{ itemId: item, quantity: 2 }] }).expect(201);
  await call('post', '/forms', who).send({ soldierId, signatureImage: PNG, lines: [{ itemId: item, quantity: 3 }] }).expect(201);
  await call('post', '/counts', who).send({ lines: [{ itemId: item, counted: 7 }] }).expect(201);
  await call('post', '/rasaps/A', who).send({ soldierId }).expect(201);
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

  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E איפוס', 'E2E-QR'), ('${OTHER}', 'E2E אחר', 'E2E-QS')`);
  await ownerExec(`INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES (gen_random_uuid()::text, '${B}', 'A', 'פלוגה א', 1), (gen_random_uuid()::text, '${OTHER}', 'A', 'פלוגה א', 1)`);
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
  const person = (battalionId: string, firstName: string, n: number) =>
    runAsBattalion(battalionId, () => prisma.soldier.create({ data: { firstName, lastName: 'E2E-איפוס', company: 'A', personalNumber: `33${n}` } })).then((x) => x.id);
  soldier.a = await person(B, 'דנה', 1);
  soldier.x = await person(OTHER, 'זר', 2);
  await enlistEveryone(prisma, B);
  await enlistEveryone(prisma, OTHER);
  await fill('admin', soldier.a, 'E2E ווסט');
  await fill('other', soldier.x, 'E2E אחר');
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('who may reset', () => {
  it('is for admin only: a logistics user with אפסנאות is refused both the preview and the reset', async () => {
    await call('get', '/reset', 'qm').expect(403);
    await call('post', '/reset', 'qm').send({ confirm: PHRASE }).expect(403);
  });

  it('needs the typed phrase exactly, and erases nothing otherwise', async () => {
    const before = await held(B);
    await call('post', '/reset', 'admin').send({}).expect(400);
    await call('post', '/reset', 'admin').send({ confirm: 'כן' }).expect(400);
    await call('post', '/reset', 'admin').send({ confirm: 'מחק' }).expect(400);
    expect(await held(B)).toEqual(before);
  });
});

describe('the preview', () => {
  it('says what a reset would erase', async () => {
    const counts = (await call('get', '/reset', 'admin').expect(200)).body;
    expect(counts).toEqual({ items: 1, forms: 2, movements: expect.any(Number), counts: 1, holdings: 1, rasaps: 1 });
    expect(counts.movements).toBeGreaterThan(2);
  });
});

describe('the reset', () => {
  let removed: Record<string, number>;

  it('erases every אפסנאות row of this battalion and says how many', async () => {
    removed = (await call('post', '/reset', 'admin').send({ confirm: PHRASE }).expect(201)).body;
    expect(removed).toMatchObject({ items: 1, forms: 2, counts: 1, countLines: 1, holdings: 1, rasaps: 1, formLines: 2 });
    const now = await held(B);
    for (const [table, n] of Object.entries(now)) expect(n, table).toBe('0');
  });

  it('leaves another battalion’s אפסנאות exactly as it was', async () => {
    const other = await held(OTHER);
    expect(other).toMatchObject({ items: '1', forms: '2', counts: '1', holdings: '1', rasaps: '1' });
  });

  it('leaves the soldiers, the companies, the users and the module setting', async () => {
    const [row] = await ownerQuery<{ soldiers: string; companies: string; users: string; module: string }>(
      `SELECT (SELECT count(*) FROM soldiers WHERE battalion_id = '${B}')::text AS soldiers,
              (SELECT count(*) FROM companies WHERE battalion_id = '${B}')::text AS companies,
              (SELECT count(*) FROM users WHERE battalion_id = '${B}')::text AS users,
              (SELECT count(*) FROM app_settings WHERE battalion_id = '${B}' AND key = 'module.quartermaster')::text AS module`,
    );
    expect(row).toEqual({ soldiers: '1', companies: '1', users: '2', module: '1' });
  });

  it('records who did it and how much in the security log', async () => {
    const events = await ownerQuery<{ type: string; detail: string }>(`SELECT type, detail FROM security_events WHERE battalion_id = '${B}' AND type = 'QM_RESET'`);
    expect(events).toHaveLength(1);
    expect(JSON.parse(events[0]?.detail ?? '{}')).toMatchObject({ items: 1, forms: 2 });
  });

  it('can be followed by a fresh start: the catalog is empty and form numbering begins again at 1', async () => {
    expect((await call('get', '/items?includeInactive=true', 'admin').expect(200)).body).toEqual([]);
    const item = (await call('post', '/items', 'admin').send({ name: 'E2E חדש', openingQty: 5 }).expect(201)).body.id as string;
    const form = await call('post', '/forms', 'admin').send({ soldierId: soldier.a, signatureImage: PNG, lines: [{ itemId: item, quantity: 1 }] }).expect(201);
    expect(form.body).toMatchObject({ formNo: 1, kind: 'ISSUE', supersedesFormId: null });
  });

  it('can be run on an empty אפסנאות, and then erases nothing', async () => {
    await call('post', '/reset', 'admin').send({ confirm: PHRASE }).expect(201);
    const again = (await call('post', '/reset', 'admin').send({ confirm: PHRASE }).expect(201)).body;
    expect(again).toMatchObject({ items: 0, forms: 0, movements: 0 });
  });
});

describe('the guards', () => {
  it('still refuse every other delete and update after a reset, even with the reset flag set by hand', async () => {
    const item = (await call('post', '/items', 'admin').send({ name: 'E2E מוגן', openingQty: 5 }).expect(201)).body.id as string;
    await call('post', '/forms', 'admin').send({ soldierId: soldier.a, signatureImage: PNG, lines: [{ itemId: item, quantity: 1 }] }).expect(201);
    // Setting the flag is not enough: the guard also needs to be inside the reset function.
    await expect(ownerExec(`SET app.qm_reset = 'on'; UPDATE qm_forms SET notes = 'x' WHERE battalion_id = '${B}'`)).rejects.toThrow(/append-only/);
    await expect(ownerExec(`SET app.qm_reset = 'on'; DELETE FROM qm_movements WHERE battalion_id = '${B}'`)).rejects.toThrow(/append-only/);
    await expect(ownerExec(`DELETE FROM qm_count_lines WHERE battalion_id = '${B}'`).then(() => ownerExec(`DELETE FROM qm_forms WHERE battalion_id = '${B}'`))).rejects.toThrow(/append-only/);
  });

  it('keep the reset out of reach of the application role except through the function', async () => {
    const [fn] = await ownerQuery<{ secdef: boolean; exec: boolean }>(
      `SELECT p.prosecdef AS secdef, has_function_privilege('logistics_app', p.oid, 'EXECUTE') AS exec FROM pg_proc p WHERE p.proname = 'qm_reset_battalion_data'`,
    );
    expect(fn).toEqual({ secdef: true, exec: true });
  });
});

describe('with אפסנאות off', () => {
  it('refuses the reset like everything else of it', async () => {
    await ownerExec(`UPDATE app_settings SET value = 'false' WHERE battalion_id = '${B}' AND key = 'module.quartermaster'`);
    await call('post', '/reset', 'admin').send({ confirm: PHRASE }).expect(403);
    await ownerExec(`UPDATE app_settings SET value = 'true' WHERE battalion_id = '${B}' AND key = 'module.quartermaster'`);
  });
});
