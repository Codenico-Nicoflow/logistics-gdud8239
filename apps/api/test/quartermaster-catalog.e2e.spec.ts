/**
 * אפסנאות's catalog and stock. Runs in a battalion of its own so that switching the module on cannot collide with
 * the other specs, which reset the home battalion's module switches. Proves the three gates (module, domain, role),
 * that מצבה is derived from the history and never typed, that the history cannot be rewritten, and that another
 * battalion sees none of it.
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
import { ownerExec, ownerExecUnguarded, ownerQuery } from './owner';

const QM = '00000000-0000-4000-8000-0000000c0a01';
const OTHER = '00000000-0000-4000-8000-0000000c0a02';
const PASSWORD = 'e2e-qm-password-123';
const NAMES = {
  admin: 'e2e_qm_admin',
  qm: 'e2e_qm_staff',
  armory: 'e2e_qm_armory',
  viewer: 'e2e_qm_viewer',
  other: 'e2e_qm_other',
} as const;

let app: INestApplication;
let prisma: PrismaService;
const jars: Record<string, string> = {};

const call = (method: 'get' | 'post' | 'patch', url: string, who: keyof typeof NAMES) =>
  request(app.getHttpServer())[method](`/api/quartermaster${url}`).set('Cookie', jars[who] as string);

async function cleanup(): Promise<void> {
  await ownerExecUnguarded(`DELETE FROM qm_movements WHERE battalion_id IN ('${QM}','${OTHER}')`);
  await ownerExec(`DELETE FROM qm_items WHERE battalion_id IN ('${QM}','${OTHER}')`);
  await ownerExec(`DELETE FROM app_settings WHERE battalion_id IN ('${QM}','${OTHER}')`);
  await ownerExec(`DELETE FROM security_events WHERE battalion_id IN ('${QM}','${OTHER}')`);
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_qm_%'`);
  await ownerExec(`DELETE FROM battalions WHERE id IN ('${QM}','${OTHER}')`);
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

  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${QM}', 'E2E אפסנאות', 'E2E-QM'), ('${OTHER}', 'E2E אחר', 'E2E-QO')`);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const make = (battalionId: string, username: string, data: { role: 'admin' | 'logistics' | 'viewer'; armoryAccess?: boolean; quartermasterAccess?: boolean }) =>
    runAsBattalion(battalionId, () => prisma.user.create({ data: { username, displayName: username, passwordHash, battalionId, ...data } }));
  await make(QM, NAMES.admin, { role: 'admin' });
  await make(QM, NAMES.qm, { role: 'logistics', armoryAccess: false, quartermasterAccess: true });
  await make(QM, NAMES.armory, { role: 'logistics' });
  await make(QM, NAMES.viewer, { role: 'viewer' });
  await make(OTHER, NAMES.other, { role: 'admin' });
  for (const username of Object.values(NAMES)) {
    const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password: PASSWORD }).expect(200);
    jars[Object.keys(NAMES).find((k) => NAMES[k as keyof typeof NAMES] === username) as string] = (res.headers['set-cookie'] as unknown as string[])
      .map((c) => c.split(';')[0])
      .join('; ');
  }
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

const switchModule = (battalionId: string, on: boolean) =>
  ownerExec(
    `INSERT INTO app_settings (battalion_id, key, value, updated_at) VALUES ('${battalionId}', 'module.quartermaster', '${on}', now())
     ON CONFLICT (battalion_id, key) DO UPDATE SET value = EXCLUDED.value`,
  );

describe('the gates', () => {
  it('refuses everyone while the module is off, which is its default', async () => {
    await call('get', '/items', 'admin').expect(403);
    await call('get', '/items', 'qm').expect(403);
  });

  it('with the module on: admin and a quartermaster logistics user pass; an armory-only logistics user and a viewer do not', async () => {
    await switchModule(QM, true);
    await call('get', '/items', 'admin').expect(200);
    await call('get', '/items', 'qm').expect(200);
    await call('get', '/items', 'armory').expect(403);
    await call('get', '/items', 'viewer').expect(403);
  });

  it('lets a quartermaster logistics user add and edit items too, but not an armory-only one or a viewer', async () => {
    const created = await call('post', '/items', 'qm').send({ name: 'E2E ווסט' }).expect(201);
    await call('patch', `/items/${created.body.id}`, 'qm').send({ name: 'E2E ווסט ב' }).expect(200);
    await call('post', `/items/${created.body.id}/intake`, 'qm').send({ quantity: 1 }).expect(201);
    await call('post', '/items', 'armory').send({ name: 'E2E ווסט ג' }).expect(403);
    await call('post', '/items', 'viewer').send({ name: 'E2E ווסט ד' }).expect(403);
  });
});

describe('stock', () => {
  let id: string;

  it('starts an item with an opening movement and derives מצבה from it', async () => {
    const res = await call('post', '/items', 'admin').send({ name: 'E2E קסדה', openingQty: 50 }).expect(201);
    id = res.body.id;
    expect(res.body.stockQty).toBe(50);
    const moves = await call('get', `/movements?itemId=${id}`, 'admin').expect(200);
    expect(moves.body).toHaveLength(1);
    expect(moves.body[0]).toMatchObject({ kind: 'OPENING', quantity: 50, itemNameSnapshot: 'E2E קסדה' });
  });

  it('refuses a second item with the same name', async () => {
    await call('post', '/items', 'admin').send({ name: 'E2E קסדה' }).expect(409);
  });

  it('adds on intake and takes away on a write-off, and never lets מצבה go below zero', async () => {
    expect((await call('post', `/items/${id}/intake`, 'qm').send({ quantity: 10, note: 'הגיע מהמחסן' }).expect(201)).body.stockQty).toBe(60);
    expect((await call('post', `/items/${id}/write-off`, 'qm').send({ quantity: 5, reason: 'אבד באימון' }).expect(201)).body.stockQty).toBe(55);
    await call('post', `/items/${id}/write-off`, 'qm').send({ quantity: 56, reason: 'יותר ממה שיש' }).expect(409);
  });

  it('demands a reason for a write-off and a positive quantity everywhere', async () => {
    await call('post', `/items/${id}/write-off`, 'qm').send({ quantity: 1 }).expect(400);
    await call('post', `/items/${id}/write-off`, 'qm').send({ quantity: 1, reason: ' ' }).expect(400);
    await call('post', `/items/${id}/intake`, 'qm').send({ quantity: 0 }).expect(400);
    await call('post', `/items/${id}/intake`, 'qm').send({ quantity: -3 }).expect(400);
  });

  it('keeps מצבה equal to what the history adds up to', async () => {
    const [row] = await ownerQuery<{ stock: string; summed: string }>(
      `SELECT i.stock_qty::text AS stock,
              COALESCE(SUM(CASE WHEN m.kind = 'WRITE_OFF' THEN -m.quantity ELSE m.quantity END), 0)::text AS summed
       FROM qm_items i LEFT JOIN qm_movements m ON m.item_id = i.id WHERE i.id = $1 GROUP BY i.id`,
      [id],
    );
    expect(row?.stock).toBe(row?.summed);
  });

  it('records who did it and keeps the item name as it was', async () => {
    await call('patch', `/items/${id}`, 'admin').send({ name: 'E2E קסדה חדשה' }).expect(200);
    const moves = await call('get', `/movements?itemId=${id}`, 'admin').expect(200);
    const last = moves.body[0] as { actorNameSnapshot: string; itemNameSnapshot: string };
    expect(last.actorNameSnapshot).toBe(NAMES.qm);
    expect(last.itemNameSnapshot).toBe('E2E קסדה');
  });

  it('refuses stock movements on a deactivated item but keeps its history readable', async () => {
    await call('patch', `/items/${id}`, 'admin').send({ isActive: false }).expect(200);
    await call('post', `/items/${id}/intake`, 'qm').send({ quantity: 1 }).expect(400);
    expect((await call('get', '/items', 'admin')).body.some((i: { id: string }) => i.id === id)).toBe(false);
    expect((await call('get', '/items?includeInactive=true', 'admin')).body.some((i: { id: string }) => i.id === id)).toBe(true);
    expect((await call('get', `/movements?itemId=${id}`, 'admin')).body.length).toBeGreaterThan(1);
  });
});

describe('the history', () => {
  it('cannot be edited or deleted, even by the database owner', async () => {
    const [row] = await ownerQuery<{ id: string }>(`SELECT id FROM qm_movements WHERE battalion_id = '${QM}' LIMIT 1`);
    await expect(ownerExec(`UPDATE qm_movements SET quantity = 999 WHERE id = '${row?.id}'`)).rejects.toThrow(/append-only/);
    await expect(ownerExec(`DELETE FROM qm_movements WHERE id = '${row?.id}'`)).rejects.toThrow(/append-only/);
  });

  it('refuses a write-off with no reason and a non-positive quantity at the database, not only in the API', async () => {
    const [item] = await ownerQuery<{ id: string }>(`SELECT id FROM qm_items WHERE battalion_id = '${QM}' LIMIT 1`);
    const [actor] = await ownerQuery<{ id: string }>(`SELECT id FROM users WHERE username = '${NAMES.admin}'`);
    const insert = (kind: string, qty: number, reason: string | null) =>
      ownerExec(
        `INSERT INTO qm_movements (id, battalion_id, item_id, item_name_snapshot, kind, quantity, reason, actor_user_id, actor_name_snapshot)
         VALUES (gen_random_uuid()::text, '${QM}', '${item?.id}', 'x', '${kind}', ${qty}, ${reason === null ? 'NULL' : `'${reason}'`}, '${actor?.id}', 'x')`,
      );
    await expect(insert('WRITE_OFF', 1, null)).rejects.toThrow(/write_off_has_reason/);
    await expect(insert('INTAKE', 0, null)).rejects.toThrow(/quantity_positive/);
  });
});

describe('another battalion', () => {
  it('sees none of it, and cannot reach an item by its id', async () => {
    await switchModule(OTHER, true);
    expect((await call('get', '/items?includeInactive=true', 'other').expect(200)).body).toEqual([]);
    const [item] = await ownerQuery<{ id: string }>(`SELECT id FROM qm_items WHERE battalion_id = '${QM}' LIMIT 1`);
    await call('post', `/items/${item?.id}/intake`, 'other').send({ quantity: 1 }).expect(404);
    expect((await call('get', '/movements', 'other').expect(200)).body).toEqual([]);
  });
});

describe('two clerks at once', () => {
  it('cannot together write off more than is in stock', async () => {
    const created = await call('post', '/items', 'admin').send({ name: 'E2E מקביל', openingQty: 10 }).expect(201);
    const id = created.body.id as string;
    const attempts = await Promise.all(
      Array.from({ length: 4 }, () => call('post', `/items/${id}/write-off`, 'qm').send({ quantity: 4, reason: 'במקביל' })),
    );
    expect(attempts.filter((r) => r.status === 201)).toHaveLength(2);
    expect(attempts.filter((r) => r.status === 409)).toHaveLength(2);
    const items = (await call('get', '/items', 'admin')).body as { id: string; stockQty: number }[];
    expect(items.find((i) => i.id === id)?.stockQty).toBe(2);
  });
});
