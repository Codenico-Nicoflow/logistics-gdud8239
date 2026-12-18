/**
 * קליטת ציוד — registering stock that arrived at the armory, as serials
 * or as a bulk quantity bump, before any of it can be assigned or signed out.
 */
import 'dotenv/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

const ADMIN = { username: 'e2e_intake_admin', password: 'e2e-intake-admin-123' };
const STAFF = { username: 'e2e_intake_staff', password: 'e2e-intake-staff-123' };
const SERIALIZED_ITEM = 'E2E רובה קליטה';
const BULK_ITEM = 'E2E כוונת קליטה';

let app: INestApplication;
let prisma: PrismaService;
let adminJar: string;
let staffJar: string;
let serializedId: string;
let bulkId: string;

async function cleanup(): Promise<void> {
  const items = await prisma.item.findMany({
    where: { name: { in: [SERIALIZED_ITEM, BULK_ITEM] } },
    select: { id: true },
  });
  const itemIds = items.map((i) => i.id);
  await prisma.itemInstance.deleteMany({ where: { itemId: { in: itemIds } } });
  await prisma.item.deleteMany({ where: { id: { in: itemIds } } });
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.init();
  prisma = app.get(PrismaService);

  await prisma.user.deleteMany({ where: { username: { in: [ADMIN.username, STAFF.username] } } });
  await prisma.user.create({
    data: {
      username: ADMIN.username,
      displayName: 'מנהל הבדיקה',
      role: 'admin',
      passwordHash: await bcrypt.hash(ADMIN.password, 12),
    },
  });
  await prisma.user.create({
    data: {
      username: STAFF.username,
      displayName: 'מנפק הבדיקה',
      role: 'logistics',
      passwordHash: await bcrypt.hash(STAFF.password, 12),
    },
  });

  const adminRes = await request(app.getHttpServer()).post('/api/auth/login').send(ADMIN).expect(200);
  adminJar = (adminRes.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  const staffRes = await request(app.getHttpServer()).post('/api/auth/login').send(STAFF).expect(200);
  staffJar = (staffRes.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
});

afterAll(async () => {
  await cleanup();
  await prisma?.user.deleteMany({ where: { username: { in: [ADMIN.username, STAFF.username] } } });
  await app?.close();
});

beforeEach(async () => {
  await cleanup();
  const serialized = await prisma.item.create({
    data: { name: SERIALIZED_ITEM, category: 'WEAPON', isSerialized: true, authorizedQty: 0 },
  });
  const bulk = await prisma.item.create({
    data: { name: BULK_ITEM, category: 'OPTICS', isSerialized: false, authorizedQty: 5 },
  });
  serializedId = serialized.id;
  bulkId = bulk.id;
});

function post(body: object, jar: string) {
  return request(app.getHttpServer()).post('/api/intake').set('Cookie', jar).send(body);
}

describe('קליטת ציוד', () => {
  it('registers serials and bumps bulk quantity in one submit', async () => {
    const res = await post(
      {
        rows: [
          { itemId: serializedId, kind: 'serial', serial: 'INTAKE-1' },
          { itemId: serializedId, kind: 'serial', serial: 'INTAKE-2' },
          { itemId: bulkId, kind: 'bulk', quantity: 10 },
        ],
      },
      adminJar,
    ).expect(201);

    expect(res.body.serialsCreated).toBe(2);
    expect(res.body.serialsSkipped).toBe(0);
    expect(res.body.bulkItemsUpdated).toBe(1);

    const instances = await prisma.itemInstance.findMany({ where: { itemId: serializedId } });
    expect(instances).toHaveLength(2);
    expect(instances.every((i) => i.status === 'OK')).toBe(true);

    const bulkItem = await prisma.item.findUniqueOrThrow({ where: { id: bulkId } });
    expect(bulkItem.authorizedQty).toBe(15);
  });

  it('skips a serial that already exists rather than failing the batch', async () => {
    await prisma.itemInstance.create({ data: { itemId: serializedId, serial: 'INTAKE-DUP', status: 'OK' } });

    const res = await post(
      { rows: [{ itemId: serializedId, kind: 'serial', serial: 'INTAKE-DUP' }] },
      adminJar,
    ).expect(201);

    expect(res.body.serialsCreated).toBe(0);
    expect(res.body.serialsSkipped).toBe(1);
  });

  it('lists a serial already in stock, with its state, on the check', async () => {
    await prisma.itemInstance.create({ data: { itemId: serializedId, serial: 'DUP-R', status: 'IN_REPAIR' } });
    await prisma.itemInstance.create({ data: { itemId: serializedId, serial: 'WRITTEN', status: 'OK', inStock: false } });

    const res = await request(app.getHttpServer())
      .post('/api/intake/check')
      .set('Cookie', adminJar)
      .send({
        rows: [
          { itemId: serializedId, kind: 'serial', serial: 'DUP-R' },
          { itemId: serializedId, kind: 'serial', serial: 'WRITTEN' },
          { itemId: serializedId, kind: 'serial', serial: 'FRESH' },
        ],
      })
      .expect(201);

    expect(res.body).toEqual([{ itemId: serializedId, serial: 'DUP-R', status: 'IN_REPAIR', holder: null }]);
  });

  it('add_to_qty raises מצבה by one without a new מסד and logs it', async () => {
    await prisma.itemInstance.create({ data: { itemId: serializedId, serial: 'DUP-Q', status: 'OK' } });
    await prisma.item.update({ where: { id: serializedId }, data: { authorizedQty: 4 } });

    const res = await post(
      { rows: [{ itemId: serializedId, kind: 'serial', serial: 'DUP-Q', onDuplicate: 'add_to_qty' }] },
      adminJar,
    ).expect(201);

    expect(res.body.serialsAddedToQty).toBe(1);
    expect(res.body.serialsCreated).toBe(0);
    expect(await prisma.itemInstance.count({ where: { itemId: serializedId } })).toBe(1);
    expect((await prisma.item.findUniqueOrThrow({ where: { id: serializedId } })).authorizedQty).toBe(5);
    const log = await prisma.intakeRecord.findMany({ where: { itemId: serializedId } });
    expect(log).toHaveLength(1);
    expect(log[0]?.serial).toBe('DUP-Q');
  });

  it('restore puts a repair מסד back to תקין, logs the return and leaves מצבה alone', async () => {
    await prisma.itemInstance.create({ data: { itemId: serializedId, serial: 'DUP-T', status: 'IN_REPAIR' } });
    await prisma.item.update({ where: { id: serializedId }, data: { authorizedQty: 4 } });

    const res = await post(
      { rows: [{ itemId: serializedId, kind: 'serial', serial: 'DUP-T', onDuplicate: 'restore' }] },
      adminJar,
    ).expect(201);

    expect(res.body.serialsRestored).toBe(1);
    expect((await prisma.itemInstance.findFirstOrThrow({ where: { itemId: serializedId } })).status).toBe('OK');
    expect((await prisma.item.findUniqueOrThrow({ where: { id: serializedId } })).authorizedQty).toBe(4);
    expect((await prisma.intakeRecord.findMany({ where: { itemId: serializedId } })).map((r) => r.kind)).toEqual(['FROM_REPAIR']);
  });

  it('restore on a מסד that is already תקין is a skip', async () => {
    await prisma.itemInstance.create({ data: { itemId: serializedId, serial: 'DUP-OK', status: 'OK' } });
    const res = await post(
      { rows: [{ itemId: serializedId, kind: 'serial', serial: 'DUP-OK', onDuplicate: 'restore' }] },
      adminJar,
    ).expect(201);
    expect(res.body.serialsSkipped).toBe(1);
    expect(res.body.serialsRestored).toBe(0);
  });

  it('the same serial twice in one sheet adds it once and skips the second', async () => {
    const res = await post(
      {
        rows: [
          { itemId: serializedId, kind: 'serial', serial: 'TWICE' },
          { itemId: serializedId, kind: 'serial', serial: 'TWICE' },
        ],
      },
      adminJar,
    ).expect(201);
    expect(res.body.serialsCreated).toBe(1);
    expect(res.body.serialsSkipped).toBe(1);
  });

  it('refuses a serial row with no serial', async () => {
    await post({ rows: [{ itemId: serializedId, kind: 'serial' }] }, adminJar).expect(400);
  });

  it('refuses a bulk row with no quantity', async () => {
    await post({ rows: [{ itemId: bulkId, kind: 'bulk' }] }, adminJar).expect(400);
  });

  it('refuses a bulk row for an item that requires a מסד', async () => {
    await post({ rows: [{ itemId: serializedId, kind: 'bulk', quantity: 5 }] }, adminJar).expect(
      400,
    );
  });

  it('is admin-only', async () => {
    await post(
      { rows: [{ itemId: serializedId, kind: 'serial', serial: 'INTAKE-3' }] },
      staffJar,
    ).expect(403);
  });
});

describe('יומן קליטות', () => {
  const records = (jar: string, query = '') =>
    request(app.getHttpServer()).get(`/api/intake/records${query}`).set('Cookie', jar);

  it('logs each מסד and bulk row that really arrived, and nothing for a מסד already in stock', async () => {
    await prisma.itemInstance.create({ data: { itemId: serializedId, serial: 'LOG-DUP', status: 'OK' } });
    await post(
      {
        rows: [
          { itemId: serializedId, kind: 'serial', serial: 'LOG-1', notes: 'מחטיבה' },
          { itemId: serializedId, kind: 'serial', serial: 'LOG-DUP' },
          { itemId: bulkId, kind: 'bulk', quantity: 7 },
        ],
      },
      adminJar,
    ).expect(201);

    const res = await records(adminJar).expect(200);
    const mine = (res.body as { itemId: string; kind: string; serial: string | null; quantity: number; notes: string | null; actorName: string }[]).filter(
      (r) => r.itemId === serializedId || r.itemId === bulkId,
    );
    expect(mine).toHaveLength(2);
    expect(mine.find((r) => r.serial === 'LOG-1')).toMatchObject({ kind: 'INTAKE', quantity: 1, notes: 'מחטיבה', actorName: 'מנהל הבדיקה' });
    expect(mine.find((r) => r.itemId === bulkId)).toMatchObject({ kind: 'INTAKE', serial: null, quantity: 7 });
  });

  it('logs a מסד counted into מצבה and a מסד sent to repair and back', async () => {
    const held = await prisma.itemInstance.create({ data: { itemId: serializedId, serial: 'LOG-HELD', status: 'OK', inStock: false } });
    await request(app.getHttpServer())
      .patch(`/api/items/instances/${held.id}/stock`)
      .set('Cookie', adminJar)
      .send({ inStock: true })
      .expect(200);
    await request(app.getHttpServer()).patch(`/api/items/instances/${held.id}/status`).set('Cookie', staffJar).send({ status: 'IN_REPAIR' }).expect(200);
    await request(app.getHttpServer()).patch(`/api/items/instances/${held.id}/status`).set('Cookie', staffJar).send({ status: 'OK' }).expect(200);
    // A status change that is not about repair leaves nothing behind.
    await request(app.getHttpServer()).patch(`/api/items/instances/${held.id}/status`).set('Cookie', staffJar).send({ status: 'FAULTY' }).expect(200);

    const res = await records(staffJar, '?kind=TO_REPAIR').expect(200);
    expect((res.body as { itemId: string }[]).filter((r) => r.itemId === serializedId)).toHaveLength(1);
    const all = await records(staffJar).expect(200);
    const kinds = (all.body as { itemId: string; kind: string }[]).filter((r) => r.itemId === serializedId).map((r) => r.kind).sort();
    expect(kinds).toEqual(['ADD_TO_STOCK', 'FROM_REPAIR', 'TO_REPAIR']);
  });

  it('is append-only', async () => {
    await post({ rows: [{ itemId: serializedId, kind: 'serial', serial: 'LOG-AO' }] }, adminJar).expect(201);
    await expect(prisma.intakeRecord.deleteMany({ where: { itemId: serializedId } })).rejects.toThrow();
  });

  it('refuses a range that ends before it starts', async () => {
    await records(adminJar, '?from=2026-12-10&to=2026-12-01').expect(400);
  });
});
