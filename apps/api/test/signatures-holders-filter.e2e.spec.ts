/**
 * חתימות: who holds one of several item types ("נגב או מאג"), or all of them. Only open signatures count, and the
 * other filters (company, search) still narrow the same list.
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

const B = '00000000-0000-4000-8000-0000000c0f71';
const PASSWORD = 'e2e-hf-password-123';
const ADMIN = 'e2e_hf_admin';

let app: INestApplication;
let prisma: PrismaService;
let jar = '';
const item: Record<string, string> = {};
const get = (query: string) => request(app.getHttpServer()).get(`/api/signatures/holders?${query}`).set('Cookie', jar);
const names = async (query: string): Promise<string[]> => ((await get(query).expect(200)).body.rows as { firstName: string }[]).map((r) => r.firstName).sort();

async function cleanup(): Promise<void> {
  await ownerExecUnguarded(`DELETE FROM movements WHERE battalion_id = '${B}'; DELETE FROM signatures WHERE battalion_id = '${B}'`);
  for (const t of ['items', 'soldiers', 'app_settings', 'security_events']) await ownerExec(`DELETE FROM ${t} WHERE battalion_id = '${B}'`);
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

  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E סינון', 'E2E-HF')`);
  for (const [code, name] of [['A', 'פלוגה א'], ['B', 'פלוגה ב']]) {
    await ownerExec(`INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES (gen_random_uuid()::text, '${B}', '${code}', '${name}', 1)`);
  }
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const admin = await runAsBattalion(B, () => prisma.user.create({ data: { username: ADMIN, displayName: 'מנהל', passwordHash, battalionId: B, role: 'admin' } }));
  const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username: ADMIN, password: PASSWORD }).expect(200);
  jar = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');

  await runAsBattalion(B, async () => {
    for (const name of ['נגב', 'מאג', 'M-4']) item[name] = (await prisma.item.create({ data: { name, category: 'WEAPON', isSerialized: false } })).id;
    // א: נגב + M-4. ב: מאג. ג: נגב + מאג. ד: נגב שזוכה, M-4. כולם בפלוגה א חוץ מ-ב ו-ג.
    const person = async (firstName: string, company: string, receiptNo?: string): Promise<string> =>
      (await prisma.soldier.create({ data: { firstName, lastName: 'סינון', company, ...(receiptNo ? { receiptNo } : {}) } })).id;
    const sign = async (soldierId: string, itemName: string, returned = false): Promise<void> => {
      await prisma.signature.create({
        data: { soldierId, itemId: item[itemName] as string, quantity: 1, signedByUserId: admin.id, ...(returned ? { signedAt: new Date(Date.now() - 3_600_000), returnedAt: new Date(Date.now() - 60_000) } : {}) },
      });
    };
    const a = await person('אלף', 'A', '7731');
    const b = await person('בית', 'B');
    const g = await person('גימל', 'A');
    const d = await person('דלת', 'A');
    await sign(a, 'נגב');
    await sign(a, 'M-4');
    await sign(b, 'מאג');
    await sign(g, 'נגב');
    await sign(g, 'מאג');
    await sign(d, 'נגב', true);
    await sign(d, 'M-4');
  });
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('holders filtered by item type', () => {
  it('one item: only open signatures count (a returned נגב does not make דלת a holder)', async () => {
    expect(await names(`itemIds=${item['נגב']}`)).toEqual(['אלף', 'גימל']);
    expect(await names(`itemId=${item['נגב']}`)).toEqual(['אלף', 'גימל']);
  });

  it('several items, any: holds at least one of them', async () => {
    expect(await names(`itemIds=${item['נגב']},${item['מאג']}`)).toEqual(['אלף', 'בית', 'גימל']);
    expect(await names(`itemIds=${item['נגב']},${item['מאג']}&match=any`)).toEqual(['אלף', 'בית', 'גימל']);
  });

  it('several items, all: holds every one of them', async () => {
    expect(await names(`itemIds=${item['נגב']},${item['מאג']}&match=all`)).toEqual(['גימל']);
  });

  it('still narrows by company and search, and keeps all his items on the row', async () => {
    expect(await names(`itemIds=${item['נגב']},${item['מאג']}&company=B`)).toEqual(['בית']);
    expect(await names(`itemIds=${item['נגב']},${item['מאג']}&q=${encodeURIComponent('גימל')}`)).toEqual(['גימל']);
    const rows = (await get(`itemIds=${item['נגב']}`).expect(200)).body.rows as { firstName: string; itemCount: number }[];
    // אלף holds נגב and M-4: filtering on נגב does not hide his M-4.
    expect(rows.find((r) => r.firstName === 'אלף')?.itemCount).toBe(2);
  });

  it('finds a holder by receipt number and returns it on the row', async () => {
    expect(await names('q=7731')).toEqual(['אלף']);
    const rows = (await get('q=7731').expect(200)).body.rows as { receiptNo: string | null }[];
    expect(rows[0]?.receiptNo).toBe('7731');
  });

  it('refuses a malformed filter', async () => {
    await get('itemIds=not-a-uuid').expect(400);
    await get(`itemIds=${item['נגב']}&match=both`).expect(400);
  });
});
