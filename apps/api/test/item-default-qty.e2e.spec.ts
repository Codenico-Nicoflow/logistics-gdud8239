/**
 * The quantity a plain item starts with in the 1008 basket (5 מחסניות, 3 מתפסים) is set per item by the admin.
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

const ADMIN = { username: 'e2e_defqty_admin', password: 'e2e-defqty-admin-123' };
const PREFIX = 'E2EQ ';

let app: INestApplication;
let prisma: PrismaService;
let jar: string;

const call = {
  get: (url: string) => request(app.getHttpServer()).get(`/api${url}`).set('Cookie', jar),
  post: (url: string, body: object) => request(app.getHttpServer()).post(`/api${url}`).set('Cookie', jar).send(body),
  patch: (url: string, body: object) => request(app.getHttpServer()).patch(`/api${url}`).set('Cookie', jar).send(body),
};

const newItem = (name: string, extra: object) =>
  call.post('/items', { name: PREFIX + name, category: 'GEAR', authorizedQty: 10, ...extra });

async function cleanup(): Promise<void> {
  const items = await prisma.item.findMany({ where: { name: { startsWith: PREFIX } }, select: { id: true } });
  const ids = items.map((i) => i.id);
  await prisma.itemInstance.deleteMany({ where: { itemId: { in: ids } } });
  await prisma.item.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(appValidationPipe());
  await app.init();
  prisma = app.get(PrismaService);

  await prisma.user.deleteMany({ where: { username: ADMIN.username } });
  await prisma.user.create({
    data: { username: ADMIN.username, displayName: 'מנהל כמות', role: 'admin', passwordHash: await bcrypt.hash(ADMIN.password, 12) },
  });
  const res = await request(app.getHttpServer()).post('/api/auth/login').send(ADMIN).expect(200);
  jar = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  await cleanup();
});

afterAll(async () => {
  await cleanup();
  await prisma?.user.deleteMany({ where: { username: ADMIN.username } });
  await app?.close();
});


describe('default quantity in the basket', () => {
  it('a new item starts at 1 and the admin can set it on create and later', async () => {
    const plain = (await newItem('plain', { isSerialized: false }).expect(201)).body;
    expect(plain.defaultQty).toBe(1);
    const mags = (await newItem('mags', { isSerialized: false, defaultQty: 5 }).expect(201)).body;
    expect(mags.defaultQty).toBe(5);
    const updated = (await call.patch(`/items/${plain.id}`, { defaultQty: 3 }).expect(200)).body;
    expect(updated.defaultQty).toBe(3);
    expect((await call.get(`/items`).expect(200)).body.find((i: { id: string }) => i.id === plain.id).defaultQty).toBe(3);
  });

  it('refuses 0, 100 and a non-integer', async () => {
    const item = (await newItem('bad', { isSerialized: false }).expect(201)).body;
    for (const defaultQty of [0, 100, 2.5]) await call.patch(`/items/${item.id}`, { defaultQty }).expect(400);
  });

  it('refuses more than 1 for an item that needs a מסד, and resets it when an item becomes serialized', async () => {
    await newItem('serial', { isSerialized: true, defaultQty: 4 }).expect(400);
    const item = (await newItem('flip', { isSerialized: false, defaultQty: 4 }).expect(201)).body;
    await call.patch(`/items/${item.id}`, { defaultQty: 2, isSerialized: true }).expect(400);
    const flipped = (await call.patch(`/items/${item.id}`, { isSerialized: true }).expect(200)).body;
    expect(flipped.defaultQty).toBe(1);
  });
});
