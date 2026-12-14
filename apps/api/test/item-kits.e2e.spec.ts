/**
 * ערכות — the kits an admin builds, what they pre-fill on a 1008, and the guards around them.
 *
 * Properties that matter: only an admin can edit a kit; a kit can never loop or nest past 3 levels; an
 * item that is still in a kit cannot be deleted or deactivated; every edit leaves a history row that
 * cannot be altered.
 */
import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module';
import { appValidationPipe } from '../src/common/validation-pipe';
import { PrismaService } from '../src/prisma/prisma.service';
import { ownerExec } from './owner';

const ADMIN = { username: 'e2e_kits_admin', password: 'e2e-kits-admin-123' };
const STAFF = { username: 'e2e_kits_staff', password: 'e2e-kits-staff-123' };
const PREFIX = 'E2EK ';

let app: INestApplication;
let prisma: PrismaService;
let adminJar: string;
let staffJar: string;
const id: Record<string, string> = {};

async function login(u: { username: string; password: string }): Promise<string> {
  const res = await request(app.getHttpServer()).post('/api/auth/login').send(u).expect(200);
  return (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
}

const api = (jar: string) => ({
  get: (url: string) => request(app.getHttpServer()).get(`/api${url}`).set('Cookie', jar),
  put: (url: string, body: object) => request(app.getHttpServer()).put(`/api${url}`).set('Cookie', jar).send(body),
  patch: (url: string, body: object) => request(app.getHttpServer()).patch(`/api${url}`).set('Cookie', jar).send(body),
  del: (url: string) => request(app.getHttpServer()).delete(`/api${url}`).set('Cookie', jar),
});

const line = (name: string, quantity: number) => ({ itemId: id[name], quantity });

async function cleanup(): Promise<void> {
  const items = await prisma.item.findMany({ where: { name: { startsWith: PREFIX } }, select: { id: true } });
  const ids = items.map((i) => i.id);
  await prisma.itemKitLine.deleteMany({ where: { OR: [{ itemId: { in: ids } }, { kit: { baseItemId: { in: ids } } }] } });
  await prisma.itemKit.deleteMany({ where: { baseItemId: { in: ids } } });
  await prisma.item.deleteMany({ where: { id: { in: ids } } });
  // Append-only by trigger: lift it for the delete only, as the owner (the app's role cannot alter tables).
  await ownerExec('ALTER TABLE item_kit_changes DISABLE TRIGGER item_kit_changes_no_update_delete');
  try {
    await prisma.itemKitChange.deleteMany({ where: { baseItemName: { startsWith: PREFIX } } });
  } finally {
    await ownerExec('ALTER TABLE item_kit_changes ENABLE TRIGGER item_kit_changes_no_update_delete');
  }
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(appValidationPipe());
  await app.init();
  prisma = app.get(PrismaService);

  await prisma.user.deleteMany({ where: { username: { in: [ADMIN.username, STAFF.username] } } });
  await prisma.user.create({
    data: { username: ADMIN.username, displayName: 'מנהל ערכות', role: 'admin', passwordHash: await bcrypt.hash(ADMIN.password, 12) },
  });
  await prisma.user.create({
    data: { username: STAFF.username, displayName: 'לוגיסטיקה', role: 'logistics', passwordHash: await bcrypt.hash(STAFF.password, 12) },
  });
  adminJar = await login(ADMIN);
  staffJar = await login(STAFF);

  await cleanup();
  for (const n of ['רובה', 'מחסנית', 'אופטיקה', 'נרתיק', 'כדור', 'עמוק1', 'עמוק2', 'עמוק3', 'מושבת']) {
    const created = await prisma.item.create({
      data: { name: PREFIX + n, category: 'GEAR', isSerialized: false, isActive: n !== 'מושבת' },
    });
    id[n] = created.id;
  }
  // The `line()` helper looks items up by short name, the API by catalog name.
});

afterAll(async () => {
  await cleanup();
  await prisma?.user.deleteMany({ where: { username: { in: [ADMIN.username, STAFF.username] } } });
  await app?.close();
});

describe('access', () => {
  it('refuses a non-admin on every kit route', async () => {
    const staff = api(staffJar);
    await staff.get('/item-kits').expect(403);
    await staff.get(`/item-kits/${id['רובה']}`).expect(403);
    await staff.get(`/item-kits/${id['רובה']}/history`).expect(403);
    await staff.put(`/item-kits/${id['רובה']}`, { lines: [] }).expect(403);
  });
});

describe('saving a kit', () => {
  it('saves lines in order and reads them back', async () => {
    const admin = api(adminJar);
    await admin.put(`/item-kits/${id['רובה']}`, { lines: [line('מחסנית', 5), line('אופטיקה', 1)] }).expect(200);
    const res = await admin.get(`/item-kits/${id['רובה']}`).expect(200);
    expect(res.body.lines.map((l: { item: { name: string }; quantity: number }) => [l.item.name, l.quantity])).toEqual([
      [PREFIX + 'מחסנית', 5],
      [PREFIX + 'אופטיקה', 1],
    ]);
  });

  it('answers an item with no kit with no lines, not a 404', async () => {
    const res = await api(adminJar).get(`/item-kits/${id['כדור']}`).expect(200);
    expect(res.body.lines).toEqual([]);
  });

  it('refuses a duplicate line, the base item itself, a missing item, a bad quantity and an unknown field', async () => {
    const admin = api(adminJar);
    const url = `/item-kits/${id['רובה']}`;
    await admin.put(url, { lines: [line('מחסנית', 1), line('מחסנית', 2)] }).expect(400);
    await admin.put(url, { lines: [line('רובה', 1)] }).expect(400);
    await admin.put(url, { lines: [{ itemId: '00000000-0000-4000-8000-000000000000', quantity: 1 }] }).expect(400);
    await admin.put(url, { lines: [{ ...line('מחסנית', 1), quantity: 0 }] }).expect(400);
    await admin.put(url, { lines: [{ ...line('מחסנית', 1), quantity: 100 }] }).expect(400);
    await admin.put(url, { lines: [{ ...line('מחסנית', 1), extra: true }] }).expect(400);
  });

  it('refuses an inactive item as a line', async () => {
    await api(adminJar).put(`/item-kits/${id['רובה']}`, { lines: [line('מושבת', 1)] }).expect(400);
  });

  it('a refused save leaves the kit as it was', async () => {
    const res = await api(adminJar).get(`/item-kits/${id['רובה']}`).expect(200);
    expect(res.body.lines).toHaveLength(2);
  });
});

describe('loops and depth', () => {
  it('refuses a kit that would close a loop', async () => {
    const res = await api(adminJar).put(`/item-kits/${id['מחסנית']}`, { lines: [line('רובה', 1)] }).expect(400);
    expect(res.body.message).toContain('מעגל');
  });

  it('accepts a chain of three kits', async () => {
    const admin = api(adminJar);
    await admin.put(`/item-kits/${id['עמוק3']}`, { lines: [line('כדור', 1)] }).expect(200);
    await admin.put(`/item-kits/${id['עמוק2']}`, { lines: [line('עמוק3', 1)] }).expect(200);
    await admin.put(`/item-kits/${id['עמוק1']}`, { lines: [line('עמוק2', 1)] }).expect(200);
  });

  it('refuses a kit at the bottom of that chain that would make it four deep', async () => {
    const res = await api(adminJar).put(`/item-kits/${id['כדור']}`, { lines: [line('נרתיק', 1)] }).expect(400);
    expect(res.body.message).toContain('עמוקות');
  });
});

describe('what a kit pre-fills', () => {
  const bundle = async (name: string) => {
    const res = await api(adminJar).get(`/issue-bundle?itemName=${encodeURIComponent(PREFIX + name)}`).expect(200);
    return Object.fromEntries(res.body.map((l: { item: { name: string }; quantity: number }) => [l.item.name, l.quantity]));
  };

  it('expands nested kits, multiplies quantities and merges repeated items', async () => {
    const admin = api(adminJar);
    await admin.put(`/item-kits/${id['נרתיק']}`, { lines: [line('מחסנית', 3)] }).expect(200);
    await admin.put(`/item-kits/${id['רובה']}`, { lines: [line('נרתיק', 2), line('מחסנית', 1), line('אופטיקה', 1)] }).expect(200);
    expect(await bundle('רובה')).toEqual({ [PREFIX + 'נרתיק']: 2, [PREFIX + 'מחסנית']: 7, [PREFIX + 'אופטיקה']: 1 });
  });

  it('returns the kit of a nested item on its own', async () => {
    expect(await bundle('נרתיק')).toEqual({ [PREFIX + 'מחסנית']: 3 });
  });

  it('returns nothing for an item with no kit, and for an unknown name', async () => {
    expect(await bundle('כדור')).toEqual({});
    const res = await api(adminJar).get(`/issue-bundle?itemName=${encodeURIComponent('לא קיים')}`).expect(200);
    expect(res.body).toEqual([]);
  });
});

describe('history', () => {
  it('records who saved what, before and after', async () => {
    const res = await api(adminJar).get(`/item-kits/${id['רובה']}/history`).expect(200);
    expect(res.body.length).toBeGreaterThanOrEqual(2);
    const latest = res.body[0];
    expect(latest.actorName).toBe('מנהל ערכות');
    expect(latest.after.map((l: { itemName: string }) => l.itemName)).toEqual([PREFIX + 'נרתיק', PREFIX + 'מחסנית', PREFIX + 'אופטיקה']);
    expect(latest.before.map((l: { itemName: string }) => l.itemName)).toEqual([PREFIX + 'מחסנית', PREFIX + 'אופטיקה']);
  });

  it('writes no row when a save changes nothing', async () => {
    const admin = api(adminJar);
    const before = (await admin.get(`/item-kits/${id['רובה']}/history`).expect(200)).body.length;
    await admin.put(`/item-kits/${id['רובה']}`, { lines: [line('נרתיק', 2), line('מחסנית', 1), line('אופטיקה', 1)] }).expect(200);
    expect((await admin.get(`/item-kits/${id['רובה']}/history`).expect(200)).body).toHaveLength(before);
  });

  it('cannot be edited or deleted, even directly in the database', async () => {
    const row = await prisma.itemKitChange.findFirstOrThrow({ where: { baseItemId: id['רובה'] } });
    await expect(prisma.itemKitChange.update({ where: { id: row.id }, data: { actorName: 'x' } })).rejects.toThrow();
    await expect(prisma.itemKitChange.delete({ where: { id: row.id } })).rejects.toThrow();
  });
});

describe('an item that is in a kit', () => {
  it('cannot be deleted, and the message names the kits', async () => {
    const res = await api(adminJar).del(`/items/${id['מחסנית']}`).expect(400);
    expect(res.body.message).toContain(PREFIX + 'רובה');
    expect(res.body.message).toContain(PREFIX + 'נרתיק');
  });

  it('cannot be deactivated, and the message names the kits', async () => {
    const res = await api(adminJar).patch(`/items/${id['מחסנית']}`, { isActive: false }).expect(400);
    expect(res.body.message).toContain(PREFIX + 'רובה');
  });

  it('can be deactivated once it is out of every kit', async () => {
    const admin = api(adminJar);
    await admin.put(`/item-kits/${id['נרתיק']}`, { lines: [] }).expect(200);
    await admin.put(`/item-kits/${id['רובה']}`, { lines: [line('נרתיק', 2)] }).expect(200);
    await admin.patch(`/items/${id['מחסנית']}`, { isActive: false }).expect(200);
  });

  it('deleting a base item takes its kit along and keeps the history', async () => {
    const admin = api(adminJar);
    await admin.put(`/item-kits/${id['עמוק1']}`, { lines: [] }).expect(200);
    await admin.put(`/item-kits/${id['עמוק2']}`, { lines: [] }).expect(200);
    await admin.put(`/item-kits/${id['עמוק3']}`, { lines: [line('כדור', 1)] }).expect(200);
    await admin.del(`/items/${id['עמוק3']}`).expect(200);
    const rows = await prisma.itemKitChange.findMany({ where: { baseItemId: id['עמוק3'] }, orderBy: { at: 'desc' } });
    expect(rows[0]?.after).toEqual([]);
    expect(rows[0]?.baseItemName).toBe(PREFIX + 'עמוק3');
  });
});

describe('kit items (category ערכה)', () => {
  const create = (body: object) => request(app.getHttpServer()).post('/api/items').set('Cookie', adminJar).send(body);

  it('is only a name that carries a kit: never numbered, counted, stored or stocked', async () => {
    const res = await create({
      name: PREFIX + 'ערכת זוג', category: 'KIT', isSerialized: true, inSummary: true, ifsunAllowed: true, authorizedQty: 5, yamahQty: 2, defaultQty: 3,
    }).expect(201);
    expect(res.body).toMatchObject({ category: 'KIT', isSerialized: false, inSummary: false, ifsunAllowed: false, authorizedQty: 0, yamahQty: 0, defaultQty: 1 });

    // Switching an ordinary item to a kit item forces the same, and nothing typed afterwards can undo it.
    const plain = await create({ name: PREFIX + 'רגיל', category: 'GEAR', isSerialized: false, authorizedQty: 4 }).expect(201);
    const asKit = await api(adminJar).patch(`/items/${plain.body.id}`, { category: 'KIT', inSummary: true, authorizedQty: 9 }).expect(200);
    expect(asKit.body).toMatchObject({ category: 'KIT', inSummary: false, authorizedQty: 0 });
    const again = await api(adminJar).patch(`/items/${plain.body.id}`, { inSummary: true, isSerialized: true }).expect(200);
    expect(again.body).toMatchObject({ inSummary: false, isSerialized: false });
  });

  it('cannot be made from an item that has numbered units', async () => {
    const withUnit = await create({ name: PREFIX + 'עם מסד', category: 'WEAPON', isSerialized: true, authorizedQty: 1 }).expect(201);
    await request(app.getHttpServer()).post(`/api/items/${withUnit.body.id}/instances`).set('Cookie', adminJar).send({ serial: 'E2EK-1' }).expect(201);
    const res = await api(adminJar).patch(`/items/${withUnit.body.id}`, { category: 'KIT' }).expect(400);
    expect(res.body.message).toContain('פריט ערכה');
    await prisma.itemInstance.deleteMany({ where: { itemId: withUnit.body.id } });
  });
});
