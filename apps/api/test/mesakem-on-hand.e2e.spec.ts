/** מצבה on מסכם is what should physically be at the armory: the total less ימ״ח and what is out for repair. */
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
import { ownerExec } from './owner';

const B = '00000000-0000-4000-8000-0000000c0f91';
const ADMIN = 'e2e_oh_admin';
const PASSWORD = 'e2e-oh-password-123';
const DAY = '2026-11-03';

let app: INestApplication;
let prisma: PrismaService;
let jar = '';
const id: Record<string, string> = {};

async function cleanup(): Promise<void> {
  for (const t of ['daily_summary_lines', 'item_instances', 'items', 'app_settings', 'security_events']) await ownerExec(`DELETE FROM ${t} WHERE battalion_id = '${B}'`);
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
  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E בפועל', 'E2E-OH')`);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  await runAsBattalion(B, () => prisma.user.create({ data: { username: ADMIN, displayName: 'מנהל', passwordHash, battalionId: B, role: 'admin' } }));
  const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username: ADMIN, password: PASSWORD }).expect(200);
  jar = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  await runAsBattalion(B, async () => {
    // 153 M-16, 34 of them in ימ״ח, as the armory has it; one more out for repair.
    id.m16 = (await prisma.item.create({ data: { name: 'M-16', category: 'WEAPON', isSerialized: true, authorizedQty: 153, yamahQty: 34 } })).id;
    await prisma.itemInstance.create({ data: { itemId: id.m16 as string, serial: 'R-1', status: 'IN_REPAIR' } });
    // A serial that is only written down does not count against what is on hand.
    await prisma.itemInstance.create({ data: { itemId: id.m16 as string, serial: 'R-2', status: 'IN_REPAIR', inStock: false } });
    id.m5 = (await prisma.item.create({ data: { name: 'M5', category: 'OPTICS', isSerialized: false, authorizedQty: 20, yamahQty: 5, repairQty: 2 } })).id;
  });
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('מסכם מצבה', () => {
  it('shows what should be on hand, keeps the total beside it, and measures the gap against what is on hand', async () => {
    // 118 counted on the shelf and nothing out: exactly what should be here.
    await request(app.getHttpServer()).post('/api/mesakem').set('Cookie', jar).send({ sessionDate: DAY, lines: [{ itemId: id.m16, nashkiyaQty: 118 }] }).expect(201);
    const res = await request(app.getHttpServer()).get(`/api/mesakem/sheet?date=${DAY}`).set('Cookie', jar);
    expect([res.status, res.body.message]).toEqual([200, undefined]);
    const rows = res.body.rows as { itemId: string; authorizedQty: number; onHandQty: number; yamahQty: number; repairQty: number; gap: number | null }[];
    expect(rows.find((r) => r.itemId === id.m16)).toMatchObject({ authorizedQty: 153, onHandQty: 118, yamahQty: 34, repairQty: 1, gap: 0 });
    expect(rows.find((r) => r.itemId === id.m5)).toMatchObject({ authorizedQty: 20, onHandQty: 13, yamahQty: 5, repairQty: 2, gap: null });
    const report = (await request(app.getHttpServer()).get(`/api/reports/summary?date=${DAY}`).set('Cookie', jar).expect(200)).body as { itemId: string; authorized: number; gap: number | null }[];
    expect(report.find((r) => r.itemId === id.m16)).toMatchObject({ authorized: 118, gap: 0 });
  });
});
