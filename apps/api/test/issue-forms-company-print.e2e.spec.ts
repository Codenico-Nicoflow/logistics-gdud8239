/**
 * Printing a whole company's 1008s as one document: the latest form of every soldier who holds something, one page
 * each, only that company, nobody who has handed everything back. One battalion of its own.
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
import { ownerExec, ownerExecUnguarded } from './owner';

const B = '00000000-0000-4000-8000-0000000c0f21';
const PASSWORD = 'e2e-cp-password-123';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const NAMES = { admin: 'e2e_cp_admin', scoped: 'e2e_cp_scoped', qm: 'e2e_cp_qm' } as const;

let app: INestApplication;
let prisma: PrismaService;
const jars: Record<string, string> = {};
const soldier = { a1: '', a2: '', gone: '', b1: '', noForm: '' };
let item = '';

type Who = keyof typeof NAMES;
const as = (who: Who) => ({
  get: (url: string) => request(app.getHttpServer()).get(`/api${url}`).set('Cookie', jars[who] as string),
  post: (url: string) => request(app.getHttpServer()).post(`/api${url}`).set('Cookie', jars[who] as string),
});
const issue = (soldierId: string, quantity: number) =>
  as('admin').post('/issue-forms').send({ soldierId, signatureImage: PNG, lines: [{ itemId: item, quantity }] }).expect((r) => { if (r.status !== 201) throw new Error(JSON.stringify(r.body)); });

async function cleanup(): Promise<void> {
  await ownerExecUnguarded(
    `DELETE FROM issue_form_amendments WHERE battalion_id = '${B}';
     DELETE FROM issue_form_lines WHERE battalion_id = '${B}';
     DELETE FROM issue_forms WHERE battalion_id = '${B}';
     DELETE FROM movements WHERE battalion_id = '${B}';
     DELETE FROM signatures WHERE battalion_id = '${B}'`,
  );
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_cp_%'`);
  for (const t of ['item_instances', 'items', 'soldiers', 'app_settings', 'security_events', 'companies']) {
    await ownerExec(`DELETE FROM ${t} WHERE battalion_id = '${B}'`);
  }
  await ownerExec(`DELETE FROM form_counters WHERE battalion_id = '${B}'`);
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

  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E הדפסה', 'E2E-CP')`);
  await ownerExec(`INSERT INTO form_counters (battalion_id, next_form_no) VALUES ('${B}', 1)`);
  await ownerExec(`INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES (gen_random_uuid()::text, '${B}', 'A', 'פלוגה א', 1), (gen_random_uuid()::text, '${B}', 'B', 'פלוגה ב', 2)`);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const user = (username: string, data: { role: 'admin' | 'logistics'; armoryAccess?: boolean; quartermasterAccess?: boolean; companyScope?: string }) =>
    runAsBattalion(B, () => prisma.user.create({ data: { username, displayName: username, passwordHash, battalionId: B, ...data } }));
  await user(NAMES.admin, { role: 'admin' });
  await user(NAMES.scoped, { role: 'logistics', companyScope: 'B' });
  await user(NAMES.qm, { role: 'logistics', armoryAccess: false, quartermasterAccess: true });
  for (const [key, username] of Object.entries(NAMES)) {
    const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password: PASSWORD }).expect(200);
    jars[key] = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  }
  let n = 0;
  const person = (firstName: string, company: string) =>
    runAsBattalion(B, () => prisma.soldier.create({ data: { firstName, lastName: 'E2E-הדפסה', company, personalNumber: `88${++n}` } })).then((x) => x.id);
  soldier.a1 = await person('אלף', 'A');
  soldier.a2 = await person('בית', 'A');
  soldier.gone = await person('החזיר', 'A');
  soldier.b1 = await person('גימל', 'B');
  soldier.noForm = await person('ללאטופס', 'A');
  item = (await runAsBattalion(B, () => prisma.item.create({ data: { name: 'E2E רצועה', category: 'ACCESSORY', isSerialized: false, authorizedQty: 50 } }))).id;

  await issue(soldier.a1, 1);
  await issue(soldier.a2, 1);
  await issue(soldier.gone, 1);
  await issue(soldier.b1, 1);
  // Handed everything back: he must not be in the stack.
  const [sig] = await runAsBattalion(B, () => prisma.signature.findMany({ where: { soldierId: soldier.gone, returnedAt: null } }));
  await as('admin').post(`/signatures/${sig?.id}/return`).send({}).expect(201);
  // Equipment with no 1008 behind it (imported from the old records).
  await runAsBattalion(B, () => prisma.signature.create({ data: { soldierId: soldier.noForm, itemId: item, quantity: 1, signedByUserId: sig?.signedByUserId as string } }));
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('a company\'s 1008s in one document', () => {
  it('summarises how many forms it would hold', async () => {
    const res = await as('admin').get('/issue-forms/company-print/summary?company=A').expect(200);
    expect(res.body.forms).toBe(2);
    expect(res.body.soldiers).toBe(3);
    expect(res.body.withoutForm).toBe(1);
  });

  it('holds one form per holding soldier of that company, and nobody else', async () => {
    const res = await as('admin').get('/issue-forms/company-print?company=A').expect(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.text).toContain('אלף E2E-הדפסה');
    expect(res.text).toContain('בית E2E-הדפסה');
    expect(res.text).not.toContain('החזיר E2E-הדפסה');
    expect(res.text).not.toContain('גימל E2E-הדפסה');
    expect((res.text.match(/class="sheet"/g) ?? []).length).toBe(2);
  });

  it('needs a company, and refuses one with nothing to print', async () => {
    await as('admin').get('/issue-forms/company-print').expect(400);
    await as('admin').get('/issue-forms/company-print?company=ZZ').expect(400);
  });

  it('keeps a company-scoped user to his own company', async () => {
    await as('scoped').get('/issue-forms/company-print?company=A').expect(403);
    await as('scoped').get('/issue-forms/company-print?company=B').expect(200);
  });

  it('is not open to a user who works only in אפסנאות', async () => {
    await as('qm').get('/issue-forms/company-print?company=A').expect(403);
    await as('qm').get('/issue-forms/company-print/summary?company=A').expect(403);
  });

  it('hands the same forms over as a PDF file, under the same access rules', async () => {
    const res = await as('admin').get('/issue-forms/company-pdf?company=A').buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    await as('admin').get('/issue-forms/company-pdf').expect(400);
    await as('scoped').get('/issue-forms/company-pdf?company=A').expect(403);
    await as('qm').get('/issue-forms/company-pdf?company=A').expect(403);
  });

  it('serves one form as a PDF, and a company-scoped user cannot reach another company\'s', async () => {
    const mine = await runAsBattalion(B, () => prisma.issueForm.findFirst({ where: { soldierId: soldier.a1 } }));
    const res = await as('admin').get(`/issue-forms/${mine?.id}/pdf`).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    await as('scoped').get(`/issue-forms/${mine?.id}/pdf`).expect((r) => { if (r.status < 400) throw new Error(`got ${r.status}`); });
  });
});
