/**
 * Deleting an item says up front everything that remembers it, instead of offering the delete and failing with
 * "linked to other data".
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

const B = '00000000-0000-4000-8000-0000000c0fd1';
const ADMIN = 'e2e_dr_admin';
const PASSWORD = 'e2e-dr-password-123';

let app: INestApplication;
let prisma: PrismaService;
let jar = '';
const id: Record<string, string> = {};
const call = (method: 'get' | 'delete' | 'post', url: string) => request(app.getHttpServer())[method](`/api${url}`).set('Cookie', jar);

async function cleanup(): Promise<void> {
  await ownerExecUnguarded(`DELETE FROM signatures WHERE battalion_id = '${B}'`);
  for (const t of ['daily_summary_lines', 'items', 'soldiers', 'item_kit_changes', 'app_settings', 'security_events']) await ownerExecUnguarded(`DELETE FROM ${t} WHERE battalion_id = '${B}'`);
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
  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E מחיקה', 'E2E-DR')`);
  await ownerExec(`INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES (gen_random_uuid()::text, '${B}', 'A', 'פלוגה א', 1)`);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const admin = await runAsBattalion(B, () => prisma.user.create({ data: { username: ADMIN, displayName: 'מנהל', passwordHash, battalionId: B, role: 'admin' } }));
  const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username: ADMIN, password: PASSWORD }).expect(200);
  jar = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  await runAsBattalion(B, async () => {
    for (const name of ['נקי', 'במסכם', 'זוכה']) id[name] = (await prisma.item.create({ data: { name, category: 'OPTICS', isSerialized: false } })).id;
    const soldier = await prisma.soldier.create({ data: { firstName: 'א', lastName: 'ב', company: 'A' } });
    await prisma.signature.create({ data: { soldierId: soldier.id, itemId: id['זוכה'] as string, quantity: 1, signedByUserId: admin.id, signedAt: new Date(Date.now() - 3_600_000), returnedAt: new Date(Date.now() - 60_000) } });
  });
  await call('post', '/mesakem').send({ sessionDate: '2026-11-03', lines: [{ itemId: id['במסכם'], nashkiyaQty: 3 }] }).expect(201);
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('deleting an item', () => {
  it('names what holds on to it: a מסכם figure, or a credited signature', async () => {
    for (const [name, reason] of [['במסכם', 'מסכם נשקיה'], ['זוכה', 'חתימות שזוכו']] as const) {
      const check = (await call('get', `/items/${id[name]}/deletion-check`).expect(200)).body as { canDelete: boolean; reasons: string[] };
      expect(check.canDelete).toBe(false);
      expect(check.reasons.join()).toContain(reason);
      // Refused with the same explanation, not with a database error.
      const res = await call('delete', `/items/${id[name]}`).expect(400);
      expect(res.body.message).toContain(reason);
    }
  });

  it('still removes an item nothing remembers', async () => {
    expect((await call('get', `/items/${id['נקי']}/deletion-check`).expect(200)).body.canDelete).toBe(true);
    await call('delete', `/items/${id['נקי']}`).expect(200);
  });
});
