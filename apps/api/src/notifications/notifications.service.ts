import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { TenantService } from '../tenancy/tenant.service';
import type { Audience, NotificationType } from './notification-types';
import { israelToday } from '../common/israel-date';
import { runAsBattalion } from '../tenancy/tenant-context';

export type NotifyInput = {
  type: NotificationType;
  audience: readonly Audience[];
  title: string;
  body: string;
  url?: string;
  /** Same key, same person: sent once. Scheduled checks pass the day they are about. */
  dedupeKey?: string;
  /** The person whose action caused it: they already know. */
  exceptUserId?: string;
};

export type NotificationView = {
  id: string;
  type: string;
  title: string;
  body: string;
  url: string | null;
  createdAt: Date;
  readAt: Date | null;
  resolvedAt: Date | null;
};

const KEEP_DAYS = 30;
const LIST_LIMIT = 50;

function audienceFilter(audience: readonly Audience[]): Prisma.UserWhereInput[] {
  return audience.map((a) =>
    a === 'admins'
      ? { role: 'admin' }
      : a === 'armory'
        ? { role: 'logistics', armoryAccess: true }
        : { role: 'logistics', quartermasterAccess: true },
  );
}

/**
 * Who gets what, the bell, and the push behind it. Every call runs inside one battalion's scope, and the
 * database keeps it there: a recipient is always a person of that battalion.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
    private readonly tenants: TenantService,
  ) {}

  /**
   * Records the notification for everyone it is for and pushes it to their devices. Never throws: whatever
   * caused it (a day's check, a saved count) must not fail because a notification could not be sent.
   */
  async notify(input: NotifyInput): Promise<number> {
    try {
      const recipients = await this.prisma.user.findMany({
        where: {
          isActive: true,
          // A platform admin's stand-in is not one of the battalion's people.
          actsForId: null,
          OR: audienceFilter(input.audience),
          ...(input.exceptUserId ? { id: { not: input.exceptUserId } } : {}),
        },
        select: { id: true },
      });
      if (recipients.length === 0) return 0;
      const created = await this.prisma.notification.createManyAndReturn({
        data: recipients.map((r) => ({
          userId: r.id,
          type: input.type,
          title: input.title,
          body: input.body,
          url: input.url ?? null,
          dedupeKey: input.dedupeKey ?? null,
        })),
        skipDuplicates: true,
        select: { id: true, userId: true },
      });
      for (const n of created) {
        await this.push.sendToUser(n.userId, { title: input.title, body: input.body, url: input.url, tag: `${input.type}:${input.dedupeKey ?? n.id}` });
      }
      return created.length;
    } catch (e) {
      this.logger.error(`Notification ${input.type} failed`, e instanceof Error ? e.stack : String(e));
      return 0;
    }
  }

  /**
   * A scheduled job that failed (a backup, a Slack post). Only the platform operator hears of it, never a
   * battalion's admins (decided). They are found in every battalion rather than assumed to sit in one, each
   * row written inside its own battalion's scope. Once per job, battalion and day.
   */
  async jobFailed(job: string, battalionId: string | null, detail: string): Promise<void> {
    try {
      const where = battalionId ? ` · ${await runAsBattalion(battalionId, async () => (await this.prisma.battalion.findFirst({ select: { name: true } }))?.name ?? battalionId)}` : '';
      const title = `נכשל: ${job}`;
      const body = `${job}${where}: ${detail}`.slice(0, 400);
      const dedupeKey = `job:${job}:${battalionId ?? 'platform'}:${israelToday()}`;
      for (const id of await this.tenants.battalionIds()) {
        await runAsBattalion(id, async () => {
          const operators = await this.prisma.user.findMany({ where: { isPlatformAdmin: true, actsForId: null, isActive: true }, select: { id: true } });
          if (operators.length === 0) return;
          const created = await this.prisma.notification.createManyAndReturn({
            data: operators.map((o) => ({ userId: o.id, type: 'JOB_FAILED', title, body, dedupeKey })),
            skipDuplicates: true,
            select: { id: true, userId: true },
          });
          for (const n of created) await this.push.sendToUser(n.userId, { title, body, tag: `JOB_FAILED:${dedupeKey}` });
        });
      }
    } catch (e) {
      this.logger.error(`Could not report the failure of ${job}`, e instanceof Error ? e.stack : String(e));
    }
  }

  /** What a deadline asked for got done after all: its notifications show as טופל instead of a call to act. */
  async resolve(type: NotificationType, dedupeKey: string): Promise<void> {
    await this.prisma.notification.updateMany({ where: { type, dedupeKey, resolvedAt: null }, data: { resolvedAt: new Date() } });
  }

  async list(userId: string): Promise<{ items: NotificationView[]; unread: number }> {
    const since = new Date(Date.now() - KEEP_DAYS * 86_400_000);
    const [items, unread] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId, createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: LIST_LIMIT,
        select: { id: true, type: true, title: true, body: true, url: true, createdAt: true, readAt: true, resolvedAt: true },
      }),
      this.prisma.notification.count({ where: { userId, readAt: null, createdAt: { gte: since } } }),
    ]);
    return { items, unread };
  }

  async markRead(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.notification.updateMany({ where: { id, userId }, data: { readAt: new Date() } });
    if (count === 0) throw new NotFoundException('ההתראה לא נמצאה');
  }

  async markAllRead(userId: string): Promise<void> {
    await this.prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
  }

  @Cron('40 3 * * *', { timeZone: 'Asia/Jerusalem', name: 'prune-notifications' })
  async prune(): Promise<void> {
    const before = new Date(Date.now() - KEEP_DAYS * 86_400_000);
    await this.tenants.forEachBattalion(
      async () => {
        await this.prisma.notification.deleteMany({ where: { createdAt: { lt: before } } });
      },
      (battalionId, e) => this.logger.error(`Pruning notifications failed for ${battalionId}`, e instanceof Error ? e.stack : String(e)),
    );
  }
}
