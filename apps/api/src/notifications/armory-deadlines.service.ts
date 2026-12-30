import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { CountShift } from '@prisma/client';
import { findOperationalServicePeriod } from '../common/active-service-period';
import { israelToday } from '../common/israel-date';
import { isArmoryRestDay } from '../common/rest-day';
import { PrismaService } from '../prisma/prisma.service';
import { TenantService } from '../tenancy/tenant.service';
import { NotificationsService } from './notifications.service';
import { dayLabel } from './day-label';

const TZ = 'Asia/Jerusalem';
const SUMMARY_URL = '/reports';
const COUNTS_URL = '/reports/counts';

/** The dedupe key a deadline is sent and resolved under: the same string on both sides, or טופל never shows. */
export const deadlineKey = {
  mesakem: (day: string): string => `mesakem:${day}`,
  count: (shift: CountShift, day: string): string => `${shift === 'EVENING' ? 'evening' : 'morning'}:${day}`,
};

const label = dayLabel;

/**
 * The armory's daily cycle, checked against the clock: the מסכם by 19:00, the evening count by 20:00, the
 * morning count by 10:00 (Israel time). Only while a service period is running: outside reserve duty nobody
 * fills a מסכם, and a nightly reminder would be noise. Each check fires once per battalion per day.
 */
@Injectable()
export class ArmoryDeadlinesService {
  private readonly logger = new Logger(ArmoryDeadlinesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenants: TenantService,
    private readonly notifications: NotificationsService,
  ) {}

  private everyBattalion(name: string, check: (day: string) => Promise<void>): Promise<void> {
    const day = israelToday();
    // Closed on Shabbat and chagim (emergencies aside): nobody is expected to finish a מסכם or a count, so no reminder.
    if (isArmoryRestDay(day)) return Promise.resolve();
    return this.tenants.forEachBattalion(
      () => check(day),
      (battalionId, e) => this.logger.error(`${name} check failed for ${battalionId}`, e instanceof Error ? e.stack : String(e)),
    );
  }

  @Cron('0 19 * * *', { timeZone: TZ, name: 'deadline-mesakem' })
  mesakemCron(): Promise<void> {
    return this.everyBattalion('מסכם', (day) => this.checkMesakem(day));
  }

  @Cron('0 20 * * *', { timeZone: TZ, name: 'deadline-evening-count' })
  eveningCron(): Promise<void> {
    return this.everyBattalion('evening count', (day) => this.checkEveningCount(day));
  }

  @Cron('0 10 * * *', { timeZone: TZ, name: 'deadline-morning-count' })
  morningCron(): Promise<void> {
    return this.everyBattalion('morning count', (day) => this.checkMorningCount(day));
  }

  private async running(): Promise<boolean> {
    return (await findOperationalServicePeriod(this.prisma)) !== null;
  }

  /** Done means "סיים יום" was pressed for the day (a snapshot exists): numbers typed but not finished are not done. */
  async checkMesakem(day: string): Promise<void> {
    if (!(await this.running())) return;
    const finished = await this.prisma.dailySummarySnapshot.findFirst({ where: { sessionDate: new Date(day) }, select: { id: true } });
    if (finished) return;
    await this.notifications.notify({
      type: 'MESAKEM_NOT_FINISHED',
      audience: ['armory', 'admins'],
      title: 'המסכם של היום עוד לא נסגר',
      body: `השעה 19:00 ו"סיים יום" עוד לא נלחץ למסכם של ${label(day)}.`,
      url: SUMMARY_URL,
      dedupeKey: deadlineKey.mesakem(day),
    });
  }

  private async closed(day: string, shift: CountShift): Promise<boolean> {
    const s = await this.prisma.countSession.findFirst({ where: { sessionDate: new Date(day), shift, isClosed: true }, select: { id: true } });
    return s !== null;
  }

  /**
   * Today's evening count, and for admins only, older counts a correction reopened that nobody signed again:
   * nothing else ever looks at those, and the logistics staff are not told a מסכם was corrected (decided).
   */
  async checkEveningCount(day: string): Promise<void> {
    if (!(await this.running())) return;
    const open = !(await this.closed(day, 'EVENING'));
    const reopened = await this.prisma.countSession.findMany({
      where: { isClosed: false, sessionDate: { lt: new Date(day) }, reopens: { some: {} } },
      orderBy: { sessionDate: 'asc' },
      select: { sessionDate: true },
    });
    const reopenedDays = [...new Set(reopened.map((r) => label(r.sessionDate.toISOString().slice(0, 10))))];
    const base = { type: 'EVENING_COUNT_OPEN' as const, url: COUNTS_URL };
    const reopenedText = `${reopenedDays.length === 1 ? 'ספירה אחת שנפתחה מחדש' : `${reopenedDays.length} ספירות שנפתחו מחדש`} עוד לא נחתמה: ${reopenedDays.join(', ')}`;

    if (open) {
      const title = 'ספירת הערב עוד לא נסגרה';
      const body = `השעה 20:00 וספירת הערב של ${label(day)} עוד לא נחתמה.`;
      await this.notifications.notify({ ...base, audience: ['armory'], title, body, dedupeKey: deadlineKey.count('EVENING', day) });
      // A separate key for the admins' longer copy: closing today's count must not mark the reopened ones טופל.
      await this.notifications.notify({
        ...base,
        audience: ['admins'],
        title,
        body: reopenedDays.length ? `${body} · ${reopenedText}` : body,
        dedupeKey: reopenedDays.length ? `${deadlineKey.count('EVENING', day)}:admins` : deadlineKey.count('EVENING', day),
      });
      return;
    }
    if (reopenedDays.length) {
      await this.notifications.notify({ ...base, audience: ['admins'], title: 'ספירות שנפתחו מחדש עוד לא נחתמו', body: reopenedText, dedupeKey: `reopened:${day}` });
    }
  }

  async checkMorningCount(day: string): Promise<void> {
    if (!(await this.running())) return;
    if (await this.closed(day, 'MORNING')) return;
    await this.notifications.notify({
      type: 'MORNING_COUNT_OPEN',
      audience: ['armory', 'admins'],
      title: 'ספירת הבוקר עוד לא נסגרה',
      body: `השעה 10:00 וספירת הבוקר של ${label(day)} עוד לא נחתמה.`,
      url: COUNTS_URL,
      dedupeKey: deadlineKey.count('MORNING', day),
    });
  }
}
