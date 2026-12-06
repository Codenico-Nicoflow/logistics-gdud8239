/**
 * Erasing a soldier takes his whole history with him, through the one database function the append-only guards allow.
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

const B = '00000000-0000-4000-8000-0000000c0fd3';
const ADMIN = 'e2e_es_admin';
const PASSWORD = 'e2e-es-password-123';

let app: INestApplication;
let prisma: PrismaService;
let jar = '';
const id: Record<string, string> = {};
const call = (method: 'get' | 'delete' | 'post', url: string) => request(app.getHttpServer())[method](`/api${url}`).set('Cookie', jar);

async function cleanup(): Promise<void> {
  for (const t of ['issue_form_lines', 'issue_forms', 'movements', 'signatures', 'soldiers', 'items', 'security_events']) await ownerExecUnguarded(`DELETE FROM ${t} WHERE battalion_id = '${B}'`);
  await ownerExec(`DELETE FROM users WHERE username = '${ADMIN}'`);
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
  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E מחיקת חייל', 'E2E-ES')`);
  await ownerExec(`INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES (gen_random_uuid()::text, '${B}', 'A', 'פלוגה א', 1)`);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const admin = await runAsBattalion(B, () => prisma.user.create({ data: { username: ADMIN, displayName: 'מנהל', passwordHash, battalionId: B, role: 'admin' } }));
  const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username: ADMIN, password: PASSWORD }).expect(200);
  jar = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  await runAsBattalion(B, async () => {
    id['item'] = (await prisma.item.create({ data: { name: 'פריט', category: 'OPTICS', isSerialized: false } })).id;
    for (const [key, last] of [['gone', 'נמחק'], ['holds', 'מחזיק'], ['other', 'אחר']] as const) {
      id[key] = (await prisma.soldier.create({ data: { firstName: 'חייל', lastName: last, company: 'A' } })).id;
    }
    const base = { itemId: id['item'] as string, quantity: 1, signedByUserId: admin.id, signedAt: new Date(Date.now() - 3_600_000) };
    await prisma.signature.create({ data: { ...base, soldierId: id['gone'] as string, returnedAt: new Date(Date.now() - 60_000) } });
    await prisma.signature.create({ data: { ...base, soldierId: id['holds'] as string } });
    await prisma.signature.create({ data: { ...base, soldierId: id['other'] as string, returnedAt: new Date(Date.now() - 60_000) } });
    for (const key of ['gone', 'other']) {
      await prisma.movement.create({ data: { action: 'ISSUE', soldierId: id[key] as string, soldierNameSnapshot: 'חייל', itemId: id['item'] as string, itemNameSnapshot: 'פריט', performedByNameSnapshot: 'מנהל' } });
    }
    let no = 1;
    for (const key of ['gone', 'other']) {
      await prisma.issueForm.create({
        data: { formNo: no++, soldierId: id[key] as string, soldierNameSnapshot: 'חייל', companySnapshot: 'A', signatureImage: 'x', issuedByUserId: admin.id, issuedByNameSnapshot: 'מנהל' },
      });
    }
  });
});

afterAll(async () => {
  await cleanup();
  await app.close();
});

describe('erasing a soldier with his history', () => {
  it('shows what would go, and refuses without the typed phrase', async () => {
    const pre = await call('get', `/soldiers/${id['gone']}/erase-preview`).expect(200);
    expect(pre.body).toMatchObject({ holdsEquipment: false, counts: { forms: 1, movements: 1, signatures: 1 } });
    await call('post', `/soldiers/${id['gone']}/erase`).send({ confirm: 'כן' }).expect(400);
  });

  it('will not erase someone who still holds equipment', async () => {
    await call('post', `/soldiers/${id['holds']}/erase`).send({ confirm: 'מחק לצמיתות' }).expect(409);
    await call('get', `/soldiers/${id['holds']}`).expect(200);
  });

  it('erases him and his history, leaves everyone else\'s, and records it', async () => {
    const res = await call('post', `/soldiers/${id['gone']}/erase`).send({ confirm: 'מחק לצמיתות' }).expect(201);
    expect(res.body).toMatchObject({ forms: 1, movements: 1, signatures: 1 });
    await call('get', `/soldiers/${id['gone']}`).expect(404);
    const other = await runAsBattalion(B, async () => ({
      forms: await prisma.issueForm.count({ where: { soldierId: id['other'] as string } }),
      movements: await prisma.movement.count({ where: { soldierId: id['other'] as string } }),
      events: await prisma.securityEvent.count({ where: { type: 'SOLDIER_ERASED' } }),
    }));
    expect(other).toEqual({ forms: 1, movements: 1, events: 1 });
  });

  it('keeps the history tables append-only for everyone else', async () => {
    await expect(runAsBattalion(B, () => prisma.movement.deleteMany({ where: { soldierId: id['other'] as string } }))).rejects.toThrow(/append-only/);
  });
});
