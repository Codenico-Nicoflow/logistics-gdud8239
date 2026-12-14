/**
 * The day after a service period ends: each world is told only its own number of soldiers still holding
 * equipment, and only if there is one (אפסנאות only with its module on). And a failed scheduled job reaches the
 * platform operator only, never a battalion's admins. Runs in its own battalion.
 */
import 'dotenv/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { PeriodEndService } from '../src/notifications/period-end.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { israelToday } from '../src/common/israel-date';
import { runAsBattalion } from '../src/tenancy/tenant-context';
import { ownerExec, ownerExecUnguarded, ownerQuery } from './owner';

const B = '00000000-0000-4000-8000-0000000dead2';
const DAY = israelToday();
const yesterday = (): string => {
  const [y, m, d] = DAY.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
};
const JOB = 'E2E משימה';

let app: INestApplication;
let prisma: PrismaService;
const ids: Record<string, string> = {};
const inB = <T>(fn: () => Promise<T>): Promise<T> => runAsBattalion(B, fn);
const setQm = (on: boolean) =>
  ownerExec(`INSERT INTO app_settings (battalion_id, key, value, updated_at) VALUES ('${B}', 'module.quartermaster', '${on}', now()) ON CONFLICT (battalion_id, key) DO UPDATE SET value = EXCLUDED.value`);

async function cleanup(): Promise<void> {
  await ownerExecUnguarded(`DELETE FROM notifications WHERE dedupe_key LIKE 'job:${JOB}:%'`);
  await ownerExecUnguarded(`DELETE FROM signatures WHERE battalion_id = '${B}'`);
  for (const t of ['notifications', 'qm_holdings', 'qm_items', 'items', 'soldiers', 'service_periods', 'app_settings', 'security_events']) {
    await ownerExecUnguarded(`DELETE FROM ${t} WHERE battalion_id = '${B}'`);
  }
  await ownerExec(`DELETE FROM users WHERE battalion_id = '${B}'`);
  await ownerExec(`DELETE FROM companies WHERE battalion_id = '${B}'`);
  await ownerExec(`DELETE FROM battalions WHERE id = '${B}'`);
}

async function inbox(): Promise<{ who: string; title: string }[]> {
  const rows = await inB(() => prisma.notification.findMany({ orderBy: { createdAt: 'asc' } }));
  const who = new Map(Object.entries(ids).map(([k, v]) => [v, k]));
  return rows.map((r) => ({ who: who.get(r.userId) ?? '?', title: r.title }));
}

beforeAll(async () => {
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  await app.init();
  prisma = app.get(PrismaService);
  await cleanup();
  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E סוף תקופה', 'E2E-PE')`);
  await ownerExec(`INSERT INTO companies (id, battalion_id, code, name, sort_order) VALUES (gen_random_uuid()::text, '${B}', 'A', 'פלוגה א', 1)`);
  const passwordHash = bcrypt.hashSync('e2e-period-end-123', 10);
  const make = (key: string, data: { role: 'admin' | 'logistics'; armoryAccess?: boolean; quartermasterAccess?: boolean; isPlatformAdmin?: boolean }) =>
    inB(() => prisma.user.create({ data: { username: `e2e_pe_${key}`, displayName: key, passwordHash, battalionId: B, ...data } })).then((u) => {
      ids[key] = u.id;
    });
  await make('admin', { role: 'admin' });
  await make('armory', { role: 'logistics', armoryAccess: true });
  await make('qm', { role: 'logistics', armoryAccess: false, quartermasterAccess: true });
  await make('operator', { role: 'admin', isPlatformAdmin: true });
});

beforeEach(async () => {
  await ownerExecUnguarded(`DELETE FROM notifications WHERE battalion_id = '${B}'`);
  await ownerExecUnguarded(`DELETE FROM signatures WHERE battalion_id = '${B}'`);
  for (const t of ['qm_holdings', 'qm_items', 'items', 'soldiers', 'service_periods']) await ownerExecUnguarded(`DELETE FROM ${t} WHERE battalion_id = '${B}'`);
  await setQm(true);
});

afterAll(async () => {
  await cleanup();
  await app.close();
});

async function holding(world: 'armory' | 'qm'): Promise<void> {
  await inB(async () => {
    const soldier = await prisma.soldier.create({ data: { firstName: 'מחזיק', lastName: 'E2E', company: 'A' } });
    if (world === 'armory') {
      const item = await prisma.item.create({ data: { name: 'E2E רצועה', category: 'ACCESSORY', isSerialized: false, authorizedQty: 5 } });
      await prisma.signature.create({ data: { soldierId: soldier.id, itemId: item.id, quantity: 1, signedByUserId: ids.admin as string } });
    } else {
      const item = await prisma.qmItem.create({ data: { name: 'E2E ווסט', stockQty: 5 } });
      await prisma.qmHolding.create({ data: { soldierId: soldier.id, itemId: item.id, quantity: 1 } });
    }
  });
}
const periodEnded = (endsAt: string, status: 'ACTIVE' | 'CLOSED' | 'PLANNING' = 'ACTIVE') =>
  inB(() => prisma.servicePeriod.create({ data: { name: 'E2E תעסוקה', startsAt: new Date('2026-01-01'), endsAt: new Date(endsAt), status } }));

describe('the day after a period ends', () => {
  it('tells each world only its own, and once', async () => {
    await periodEnded(yesterday());
    await holding('armory');
    await holding('qm');
    await inB(() => app.get(PeriodEndService).check(DAY));
    await inB(() => app.get(PeriodEndService).check(DAY));
    const got = await inbox();
    const armory = got.filter((n) => n.title.includes('נשקיה')).map((n) => n.who).sort();
    const qm = got.filter((n) => n.title.includes('אפסנאות')).map((n) => n.who).sort();
    expect(armory).toEqual(['admin', 'armory', 'operator']);
    expect(qm).toEqual(['admin', 'operator', 'qm']);
  });

  it('says nothing when nobody holds anything, for a period that ended another day, or one only planned', async () => {
    await periodEnded(yesterday());
    await inB(() => app.get(PeriodEndService).check(DAY));
    await ownerExecUnguarded(`DELETE FROM service_periods WHERE battalion_id = '${B}'`);
    await holding('armory');
    await periodEnded(DAY);
    await periodEnded(yesterday(), 'PLANNING');
    await inB(() => app.get(PeriodEndService).check(DAY));
    expect(await inbox()).toEqual([]);
  });

  it('leaves אפסנאות out while its module is off', async () => {
    await setQm(false);
    await periodEnded(yesterday());
    await holding('qm');
    await inB(() => app.get(PeriodEndService).check(DAY));
    expect(await inbox()).toEqual([]);
  });
});

describe('a failed scheduled job', () => {
  it('reaches the platform operator only, once a day, naming the battalion', async () => {
    const notifications = app.get(NotificationsService);
    await notifications.jobFailed(JOB, B, 'Slack לא ענה');
    await notifications.jobFailed(JOB, B, 'Slack לא ענה');
    const mine = await ownerQuery<{ user_id: string; body: string }>(`SELECT user_id, body FROM notifications WHERE dedupe_key LIKE 'job:${JOB}:%' AND battalion_id = '${B}'`);
    expect(mine.map((r) => r.user_id)).toEqual([ids.operator]);
    expect(mine[0]?.body).toContain('E2E סוף תקופה');
    // Never a battalion's admins, in any battalion.
    const admins = await ownerQuery<{ n: string }>(
      `SELECT count(*)::text AS n FROM notifications n JOIN users u ON u.id = n.user_id WHERE n.dedupe_key LIKE 'job:${JOB}:%' AND NOT u.is_platform_admin`,
    );
    expect(admins[0]?.n).toBe('0');
  });
});
