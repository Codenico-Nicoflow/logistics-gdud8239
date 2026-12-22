/**
 * דוח להחזרה: what is still signed, per company and soldier, in each world. Stored (אפסון) units are counted apart
 * from outstanding ones, a soldier released while still holding stays in, and the two worlds keep their own gates.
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
import type { OpenHoldingsReport } from '../src/open-holdings/open-holdings.types';

const B = '00000000-0000-4000-8000-0000000c0f72';
const PASSWORD = 'e2e-oh-password-123';
const NAMES = { admin: 'e2e_oh_admin', armory: 'e2e_oh_armory', qm: 'e2e_oh_qm', viewer: 'e2e_oh_viewer' } as const;

let app: INestApplication;
let prisma: PrismaService;
const jars: Record<string, string> = {};
const get = (who: keyof typeof NAMES, url: string) => request(app.getHttpServer()).get(`/api/reports/open-holdings/${url}`).set('Cookie', jars[who] as string);
const setModule = (on: boolean) =>
  ownerExec(`INSERT INTO app_settings (battalion_id, key, value, updated_at) VALUES ('${B}', 'module.quartermaster', '${on}', now()) ON CONFLICT (battalion_id, key) DO UPDATE SET value = EXCLUDED.value`);

async function cleanup(): Promise<void> {
  await ownerExecUnguarded(`DELETE FROM ifsun_records WHERE battalion_id = '${B}'; DELETE FROM movements WHERE battalion_id = '${B}'; DELETE FROM signatures WHERE battalion_id = '${B}'`);
  for (const t of ['qm_holdings', 'qm_items', 'item_instances', 'items', 'soldiers', 'app_settings', 'security_events']) await ownerExec(`DELETE FROM ${t} WHERE battalion_id = '${B}'`);
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_oh_%'`);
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

  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E פתוח', 'E2E-OH')`);
  for (const [i, [code, name]] of [['A', 'פלוגה א'], ['B', 'פלוגה ב']].entries()) {
    await ownerExec(`INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES (gen_random_uuid()::text, '${B}', '${code}', '${name}', ${i + 1})`);
  }
  await setModule(true);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const users: Record<string, { id: string }> = {};
  const user = async (key: keyof typeof NAMES, data: { role: 'admin' | 'logistics' | 'viewer'; armoryAccess?: boolean; quartermasterAccess?: boolean }) => {
    users[key] = await runAsBattalion(B, () => prisma.user.create({ data: { username: NAMES[key], displayName: key, passwordHash, battalionId: B, ...data } }));
  };
  await user('admin', { role: 'admin' });
  await user('armory', { role: 'logistics' });
  await user('qm', { role: 'logistics', armoryAccess: false, quartermasterAccess: true });
  await user('viewer', { role: 'viewer' });
  for (const [key, username] of Object.entries(NAMES)) {
    const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password: PASSWORD }).expect(200);
    jars[key] = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  }

  await runAsBattalion(B, async () => {
    const adminId = (users.admin as { id: string }).id;
    const person = (firstName: string, company: string, isActive = true) => prisma.soldier.create({ data: { firstName, lastName: 'פתוח', company, isActive } });
    const [alef, bet, gimel, dalet] = [await person('אלף', 'A'), await person('בית', 'B'), await person('גימל', 'A', false), await person('דלת', 'A')];
    const rifle = await prisma.item.create({ data: { name: 'E2E רובה', category: 'WEAPON', isSerialized: true } });
    const strap = await prisma.item.create({ data: { name: 'E2E רצועה', category: 'ACCESSORY', isSerialized: false } });
    const serial = (s: string) => prisma.itemInstance.create({ data: { itemId: rifle.id, serial: s, inStock: false } });
    const sign = (soldierId: string, itemId: string, quantity: number, itemInstanceId?: string, returned = false) =>
      prisma.signature.create({ data: { soldierId, itemId, quantity, signedByUserId: adminId, ...(itemInstanceId ? { itemInstanceId } : {}), ...(returned ? { signedAt: new Date(Date.now() - 3_600_000), returnedAt: new Date(Date.now() - 60_000) } : {}) } });
    const r1 = await serial('OH-111');
    const r2 = await serial('OH-222');
    const sigAlef = await sign(alef.id, rifle.id, 1, r1.id);
    await sign(alef.id, strap.id, 2);
    await sign(bet.id, strap.id, 4);
    await sign(gimel.id, rifle.id, 1, r2.id);
    await sign(dalet.id, strap.id, 9, undefined, true);
    await prisma.ifsunRecord.create({
      data: { signatureId: sigAlef.id, soldierId: alef.id, soldierNameSnapshot: 'אלף', itemId: rifle.id, itemNameSnapshot: 'E2E רובה', quantity: 1, storedByUserId: adminId, storedByName: 'x' },
    });
    const vest = await prisma.qmItem.create({ data: { name: 'E2E ווסט' } });
    await prisma.qmHolding.create({ data: { soldierId: alef.id, itemId: vest.id, quantity: 2 } });
    await prisma.qmHolding.create({ data: { soldierId: gimel.id, itemId: vest.id, quantity: 1 } });
  });
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('open holdings report', () => {
  it('armory: lists open signatures only, stored units apart, released kept', async () => {
    const r = (await get('armory', 'armory').expect(200)).body as OpenHoldingsReport;
    expect(r.soldiers.map((s) => s.name)).toEqual(['אלף פתוח', 'גימל פתוח', 'בית פתוח']);
    const alef = r.soldiers[0];
    expect(alef?.stored).toBe(1);
    expect(alef?.outstanding).toBe(2);
    expect(alef?.lines.map((l) => [l.item, l.serial, l.outstanding, l.stored])).toEqual([
      expect.arrayContaining(['E2E רובה', 'OH-111', 0, 1]),
      expect.arrayContaining(['E2E רצועה', null, 2, 0]),
    ]);
    expect(r.soldiers.find((s) => s.name === 'גימל פתוח')?.isActive).toBe(false);
    expect(r.soldiers.some((s) => s.name === 'דלת פתוח')).toBe(false);
    const rifles = r.totals.find((t) => t.item === 'E2E רובה');
    expect(rifles).toMatchObject({ outstanding: 1, stored: 1 });
    expect(rifles?.byCompany['A']).toEqual({ outstanding: 1, stored: 1 });
  });

  it('narrows to one company, and refuses an unknown or doubled one', async () => {
    const r = (await get('armory', 'armory?company=B').expect(200)).body as OpenHoldingsReport;
    expect(r.soldiers.map((s) => s.name)).toEqual(['בית פתוח']);
    await get('armory', 'armory?company=ZZ').expect(404);
    // A doubled parameter must be a client error, never reach the query as something it is not.
    expect([400, 404]).toContain((await get('armory', 'armory?company=A&company=B')).status);
  });

  it('chosen soldiers only: each keeps everything he holds, the totals follow, and a bad list is refused', async () => {
    const all = (await get('armory', 'armory').expect(200)).body as OpenHoldingsReport;
    const alef = all.soldiers.find((x) => x.name === 'אלף פתוח');
    const r = (await get('armory', `armory?soldierIds=${alef?.id}`).expect(200)).body as OpenHoldingsReport;
    expect(r.onlySelected).toBe(true);
    expect(r.soldiers.map((x) => x.name)).toEqual(['אלף פתוח']);
    expect(r.soldiers[0]?.lines).toHaveLength(2);
    expect(r.totals.find((x) => x.item === 'E2E רצועה')?.outstanding).toBe(2);
    expect(all.onlySelected).toBe(false);
    // Present but empty is nobody, never the whole company.
    expect(((await get('armory', 'armory?soldierIds=').expect(200)).body as OpenHoldingsReport).soldiers).toEqual([]);
    await get('armory', 'armory?soldierIds=not-an-id').expect(400);
    await get('armory', `armory/pdf?company=A&soldierIds=${alef?.id}`).expect(200);
  });

  it('quartermaster: reads holdings by quantity, never mixed with the armory', async () => {
    const r = (await get('qm', 'quartermaster').expect(200)).body as OpenHoldingsReport;
    expect(r.totals).toHaveLength(1);
    expect(r.totals[0]).toMatchObject({ item: 'E2E ווסט', outstanding: 3, stored: 0 });
    expect(r.soldiers.map((s) => s.name)).toEqual(['אלף פתוח', 'גימל פתוח']);
  });

  it('keeps each world behind its own domain, and the module off closes אפסנאות', async () => {
    await get('qm', 'armory').expect(403);
    await get('armory', 'quartermaster').expect(403);
    await get('viewer', 'armory').expect(403);
    await setModule(false);
    try {
      await get('admin', 'quartermaster').expect(403);
      await get('admin', 'armory').expect(200);
    } finally {
      await setModule(true);
    }
  });

  it('serves a PDF and an Excel file of the same report', async () => {
    const pdf = await get('armory', 'armory/pdf?company=A').buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    const xlsx = await get('armory', 'armory/xlsx').expect(200);
    // There is no combined file: a PDF always names its company.
    await get('armory', 'armory/pdf').expect(400);
    expect(xlsx.headers['content-disposition']).toContain('open-holdings-armory-all-');
  });

  it('both worlds in one file: needs both worlds, a company for the PDF, and the module on', async () => {
    const bin = (res: request.Response, cb: (err: Error | null, body: Buffer) => void): void => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    };
    const pdf = await get('admin', 'both/pdf?company=A').buffer(true).parse(bin).expect(200);
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    const xlsx = await get('admin', 'both/xlsx').expect(200);
    expect(xlsx.headers['content-disposition']).toContain('open-holdings-both-all-');
    await get('admin', 'both/pdf').expect(400);
    // A user with one world only is refused, never given half a file.
    await get('armory', 'both/pdf?company=A').expect(403);
    await get('qm', 'both/pdf?company=A').expect(403);
    await setModule(false);
    try {
      await get('admin', 'both/pdf?company=A').expect(403);
    } finally {
      await setModule(true);
    }
  });
});
