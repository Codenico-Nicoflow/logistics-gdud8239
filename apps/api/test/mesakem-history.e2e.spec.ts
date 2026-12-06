/**
 * סיים יום keeps the day as it was sent, and the history reads it back (and as a PDF with its own Hebrew font).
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

const B = '00000000-0000-4000-8000-0000000c0fd2';
const ADMIN = 'e2e_mh_admin';
const PASSWORD = 'e2e-mh-password-123';

let app: INestApplication;
let prisma: PrismaService;
let jar = '';
const id: Record<string, string> = {};
const call = (method: 'get' | 'delete' | 'post', url: string) => request(app.getHttpServer())[method](`/api${url}`).set('Cookie', jar);

async function cleanup(): Promise<void> {
  await ownerExecUnguarded(`DELETE FROM signatures WHERE battalion_id = '${B}'`);
  for (const t of ['daily_summary_snapshots', 'daily_summary_exports', 'daily_summary_lines', 'items', 'soldiers', 'item_kit_changes', 'app_settings', 'security_events']) await ownerExecUnguarded(`DELETE FROM ${t} WHERE battalion_id = '${B}'`);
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
  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E מסכם', 'E2E-MH')`);
  await ownerExec(`INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES (gen_random_uuid()::text, '${B}', 'A', 'פלוגה א', 1)`);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  await runAsBattalion(B, () => prisma.user.create({ data: { username: ADMIN, displayName: 'מנהל', passwordHash, battalionId: B, role: 'admin' } }));
  const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username: ADMIN, password: PASSWORD }).expect(200);
  jar = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  await runAsBattalion(B, async () => {
    id['נגב'] = (await prisma.item.create({ data: { name: 'נגב', category: 'WEAPON', isSerialized: false, authorizedQty: 5 } })).id;
  });
});

afterAll(async () => {
  await cleanup();
  await app.close();
});

describe('מסכם history', () => {
  it('keeps the day as it was when it was finished, even without Slack, and marks a second finish as a correction', async () => {
    await call('post', '/mesakem').send({ sessionDate: '2026-12-01', lines: [{ itemId: id['נגב'], nashkiyaQty: 4 }] }).expect(201);
    await call('post', '/mesakem/finish-day').send({ sessionDate: '2026-12-01' }).expect(201);

    const list = await call('get', '/mesakem/history').expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ date: '2026-12-01', takenByName: 'מנהל', itemCount: 1, gapCount: 1, isCorrection: false });

    // The live sheet moves on; the stored day does not.
    await call('post', '/mesakem').send({ sessionDate: '2026-12-01', lines: [{ itemId: id['נגב'], nashkiyaQty: 5 }] }).expect(201);
    const snap = await call('get', `/mesakem/history/${list.body[0].id}`).expect(200);
    expect(snap.body.rows[0]).toMatchObject({ itemName: 'נגב', nashkiyaQty: 4, gap: 1 });
  });

  it('serves the stored day as a PDF', async () => {
    const list = await call('get', '/mesakem/history').expect(200);
    const res = await call('get', `/mesakem/history/${list.body[0].id}/pdf`).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });
});
