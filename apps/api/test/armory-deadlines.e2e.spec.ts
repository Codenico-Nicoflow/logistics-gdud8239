/**
 * The armory's daily deadlines: the 19:00 מסכם, the 20:00 evening count (with older reopened counts for
 * admins only) and the 10:00 morning count. Only while a service period runs; once per day; and a deadline met
 * later shows as טופל. Runs in its own battalion, so its service period never reaches another suite.
 */
import 'dotenv/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ArmoryDeadlinesService } from '../src/notifications/armory-deadlines.service';
import { CountsService } from '../src/counts/counts.service';
import { MesakemService } from '../src/mesakem/mesakem.service';
import { israelToday } from '../src/common/israel-date';
import { runAsBattalion } from '../src/tenancy/tenant-context';
import type { AuthUser } from '../src/auth/auth.types';
import type { INestApplication } from '@nestjs/common';
import { ownerExec, ownerExecUnguarded } from './owner';

const B = '00000000-0000-4000-8000-0000000dead1';
const DAY = israelToday();
const shift = (days: number): string => new Date(Date.UTC(+DAY.slice(0, 4), +DAY.slice(5, 7) - 1, +DAY.slice(8, 10) + days)).toISOString().slice(0, 10);

let app: INestApplication;
let prisma: PrismaService;
let deadlines: ArmoryDeadlinesService;
const ids: Record<'admin' | 'armory' | 'qm', string> = { admin: '', armory: '', qm: '' };
const inB = <T>(fn: () => Promise<T>): Promise<T> => runAsBattalion(B, fn);

async function cleanup(): Promise<void> {
  for (const t of ['notifications', 'count_session_reopens', 'count_session_figures', 'count_sessions', 'daily_summary_snapshots', 'daily_summary_exports', 'service_periods', 'security_events']) {
    await ownerExecUnguarded(`DELETE FROM ${t} WHERE battalion_id = '${B}'`);
  }
  await ownerExec(`DELETE FROM users WHERE battalion_id = '${B}'`);
  await ownerExec(`DELETE FROM battalions WHERE id = '${B}'`);
}

async function inbox(): Promise<{ who: string; type: string; body: string; dedupeKey: string | null; resolved: boolean }[]> {
  const rows = await inB(() => prisma.notification.findMany({ orderBy: { createdAt: 'asc' } }));
  const who = new Map(Object.entries(ids).map(([k, v]) => [v, k]));
  return rows.map((r) => ({ who: who.get(r.userId) ?? '?', type: r.type, body: r.body, dedupeKey: r.dedupeKey, resolved: r.resolvedAt !== null }));
}

async function runningPeriod(): Promise<void> {
  await inB(() => prisma.servicePeriod.create({ data: { name: 'E2E', startsAt: new Date(shift(-3)), endsAt: new Date(shift(3)), status: 'ACTIVE' } }));
}

beforeAll(async () => {
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  await app.init();
  prisma = app.get(PrismaService);
  deadlines = app.get(ArmoryDeadlinesService);
  await cleanup();
  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E מועדים', 'E2E-DL')`);
  const passwordHash = bcrypt.hashSync('e2e-deadlines-123', 10);
  const make = (key: string, data: { role: 'admin' | 'logistics'; armoryAccess?: boolean; quartermasterAccess?: boolean }) =>
    inB(() => prisma.user.create({ data: { username: `e2e_dl_${key}`, displayName: key, passwordHash, battalionId: B, ...data } }));
  ids.admin = (await make('admin', { role: 'admin' })).id;
  ids.armory = (await make('armory', { role: 'logistics', armoryAccess: true })).id;
  ids.qm = (await make('qm', { role: 'logistics', armoryAccess: false, quartermasterAccess: true })).id;
});

beforeEach(async () => {
  for (const t of ['notifications', 'count_session_reopens', 'count_session_figures', 'count_sessions', 'daily_summary_snapshots', 'daily_summary_exports', 'service_periods']) {
    await ownerExecUnguarded(`DELETE FROM ${t} WHERE battalion_id = '${B}'`);
  }
});

afterAll(async () => {
  await cleanup();
  await app.close();
});

describe('the 19:00 מסכם', () => {
  it('says nothing while no service period is running', async () => {
    await inB(() => deadlines.checkMesakem(DAY));
    expect(await inbox()).toEqual([]);
  });

  it('tells the armory staff and the admins once, never the quartermaster staff', async () => {
    await runningPeriod();
    await inB(() => deadlines.checkMesakem(DAY));
    await inB(() => deadlines.checkMesakem(DAY));
    expect((await inbox()).map((n) => n.who).sort()).toEqual(['admin', 'armory']);
  });

  it('is not sent for a day already finished, and a late finish marks it טופל', async () => {
    await runningPeriod();
    await inB(() => deadlines.checkMesakem(DAY));
    const actor = { id: ids.armory, displayName: 'armory' } as AuthUser;
    await inB(() => app.get(MesakemService).finishDay(DAY, actor));
    expect((await inbox()).every((n) => n.resolved)).toBe(true);

    await ownerExecUnguarded(`DELETE FROM notifications WHERE battalion_id = '${B}'`);
    await inB(() => deadlines.checkMesakem(DAY));
    expect(await inbox()).toEqual([]);
  });
});

describe('the 20:00 evening count', () => {
  it('tells the armory staff and the admins when today’s count is not closed', async () => {
    await runningPeriod();
    await inB(() => deadlines.checkEveningCount(DAY));
    expect((await inbox()).map((n) => `${n.who}:${n.type}`).sort()).toEqual(['admin:EVENING_COUNT_OPEN', 'armory:EVENING_COUNT_OPEN']);
  });

  it('adds older reopened counts to the admins’ copy only', async () => {
    await runningPeriod();
    const old = await inB(() => prisma.countSession.create({ data: { recordedByUserId: ids.armory, sessionDate: new Date(shift(-2)), shift: 'EVENING', isClosed: false } }));
    await inB(() => prisma.countSessionReopen.create({ data: { countSessionId: old.id, reopenedByUserId: ids.admin, reason: 'תיקון' } }));
    await inB(() => deadlines.checkEveningCount(DAY));
    const byWho = Object.fromEntries((await inbox()).map((n) => [n.who, n.body]));
    expect(byWho.admin).toContain('נפתחה מחדש');
    expect(byWho.armory).not.toContain('מחדש');
  });

  it('closing the count marks the reminder טופל, but not the admins’ list of reopened counts', async () => {
    await runningPeriod();
    const old = await inB(() => prisma.countSession.create({ data: { recordedByUserId: ids.armory, sessionDate: new Date(shift(-2)), shift: 'EVENING', isClosed: false } }));
    await inB(() => prisma.countSessionReopen.create({ data: { countSessionId: old.id, reopenedByUserId: ids.admin, reason: 'תיקון' } }));
    const signed = { responsibleName: 'א', responsiblePn: '1', responsibleRank: 'סמל', responsibleSignatureImage: 'data:x', officerName: 'ב', officerPn: '2', officerRank: 'סגן', officerSignatureImage: 'data:x' };
    const today = await inB(() => prisma.countSession.create({ data: { recordedByUserId: ids.armory, sessionDate: new Date(DAY), shift: 'EVENING', isClosed: false, ...signed } }));
    await inB(() => deadlines.checkEveningCount(DAY));
    await inB(() => app.get(CountsService).close(today.id));
    const byWho = Object.fromEntries((await inbox()).map((n) => [n.who, n.resolved]));
    expect(byWho).toEqual({ armory: true, admin: false });
  });

  it('with today’s count closed, still reminds the admins of a reopened one, and nobody else', async () => {
    await runningPeriod();
    await inB(() => prisma.countSession.create({ data: { recordedByUserId: ids.armory, sessionDate: new Date(DAY), shift: 'EVENING', isClosed: true } }));
    const old = await inB(() => prisma.countSession.create({ data: { recordedByUserId: ids.armory, sessionDate: new Date(shift(-1)), shift: 'MORNING', isClosed: false } }));
    await inB(() => prisma.countSessionReopen.create({ data: { countSessionId: old.id, reopenedByUserId: ids.admin, reason: 'תיקון' } }));
    await inB(() => deadlines.checkEveningCount(DAY));
    expect((await inbox()).map((n) => n.who)).toEqual(['admin']);
  });
});

describe('the 10:00 morning count', () => {
  it('reminds when it is open, and not when it is closed', async () => {
    await runningPeriod();
    await inB(() => deadlines.checkMorningCount(DAY));
    expect((await inbox()).map((n) => n.type)).toEqual(['MORNING_COUNT_OPEN', 'MORNING_COUNT_OPEN']);

    await ownerExecUnguarded(`DELETE FROM notifications WHERE battalion_id = '${B}'`);
    await inB(() => prisma.countSession.create({ data: { recordedByUserId: ids.armory, sessionDate: new Date(DAY), shift: 'MORNING', isClosed: true } }));
    await inB(() => deadlines.checkMorningCount(DAY));
    expect(await inbox()).toEqual([]);
  });
});
