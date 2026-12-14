import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { israelToday } from '../common/israel-date';
import { ModulesService } from '../modules/modules.service';
import { PrismaService } from '../prisma/prisma.service';
import { TenantService } from '../tenancy/tenant.service';
import { dayLabel } from './day-label';
import { NotificationsService } from './notifications.service';

const previousDay = (day: string): string => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
};

/**
 * The day after a service period's last day, 10:00: who still holds equipment. A soldier going home with a
 * weapon or gear still signed to him is the most expensive mistake of a reserve period. Each world is told only
 * its own number, and only if there is one.
 */
@Injectable()
export class PeriodEndService {
  private readonly logger = new Logger(PeriodEndService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenants: TenantService,
    private readonly notifications: NotificationsService,
    private readonly modules: ModulesService,
  ) {}

  @Cron('0 10 * * *', { timeZone: 'Asia/Jerusalem', name: 'period-ended-holdings' })
  cron(): Promise<void> {
    const day = israelToday();
    return this.tenants.forEachBattalion(
      () => this.check(day),
      (battalionId, e) => this.logger.error(`Period-end check failed for ${battalionId}`, e instanceof Error ? e.stack : String(e)),
    );
  }

  /** `day` is today: the periods checked are the ones whose last day was yesterday. A period only planned never ran. */
  async check(day: string): Promise<void> {
    const ended = await this.prisma.servicePeriod.findMany({ where: { endsAt: new Date(previousDay(day)), status: { not: 'PLANNING' } } });
    if (ended.length === 0) return;
    const name = ended.map((p) => `"${p.name}"`).join(', ');
    const key = ended.map((p) => p.id).sort().join(',');

    const armory = await this.prisma.signature.findMany({ where: { returnedAt: null }, distinct: ['soldierId'], select: { soldierId: true } });
    if (armory.length > 0) {
      await this.notifications.notify({
        type: 'PERIOD_ENDED_HOLDINGS',
        audience: ['armory', 'admins'],
        title: 'תקופת השרות הסתיימה וציוד נשקיה עדיין חתום',
        body: `${name} הסתיימה ב-${dayLabel(previousDay(day))}, ו-${armory.length === 1 ? 'חייל אחד עדיין חתום' : `${armory.length} חיילים עדיין חתומים`} על ציוד נשקיה.`,
        url: '/issue/documents',
        dedupeKey: `period-end:armory:${key}`,
      });
    }

    if (!(await this.modules.isOn('quartermaster'))) return;
    const qm = await this.prisma.qmHolding.findMany({ where: { quantity: { gt: 0 } }, distinct: ['soldierId'], select: { soldierId: true } });
    if (qm.length > 0) {
      await this.notifications.notify({
        type: 'PERIOD_ENDED_HOLDINGS',
        audience: ['quartermaster', 'admins'],
        title: 'תקופת השרות הסתיימה וציוד אפסנאות עדיין אצל חיילים',
        body: `${name} הסתיימה ב-${dayLabel(previousDay(day))}, ו-${qm.length === 1 ? 'חייל אחד עדיין מחזיק' : `${qm.length} חיילים עדיין מחזיקים`} ציוד אפסנאות.`,
        url: '/quartermaster/soldiers',
        dedupeKey: `period-end:qm:${key}`,
      });
    }
  }
}
