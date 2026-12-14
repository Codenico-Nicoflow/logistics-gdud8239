import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { sendNotification, WebPushError, type RequestOptions } from 'web-push';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type { SubscribeDto } from './dto/subscribe.dto';
import { isPushEndpoint } from './push-endpoint';

/** What the service worker (`apps/web/public/sw.js`) reads out of a push and shows. */
export type PushMessage = {
  title: string;
  body: string;
  /** Where a tap on the notification opens the app. */
  url?: string;
  /** Same tag replaces the previous notification on the device instead of stacking another. */
  tag?: string;
};

export type SendOutcome = { sent: number; removed: number; failed: number };

/** 404/410: the device unsubscribed, the app was deleted or permission was revoked. The row is dead. */
const GONE = new Set([404, 410]);

/**
 * Delivers Web Push to a user's devices. Without the VAPID keys in the environment there is no push at all and
 * the screens say so; nothing falls back to another channel.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private vapid(): RequestOptions['vapidDetails'] | null {
    const publicKey = this.config.get<string>('VAPID_PUBLIC_KEY');
    const privateKey = this.config.get<string>('VAPID_PRIVATE_KEY');
    const subject = this.config.get<string>('VAPID_SUBJECT');
    return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
  }

  /** The key the browser subscribes with; null when push is not set up on this deployment. */
  publicKey(): string | null {
    return this.vapid()?.publicKey ?? null;
  }

  async subscribe(user: AuthUser, dto: SubscribeDto, userAgent: string | undefined): Promise<void> {
    if (!isPushEndpoint(dto.endpoint)) throw new BadRequestException('כתובת התראות לא מוכרת');
    const data = { p256dh: dto.keys.p256dh, auth: dto.keys.auth, userAgent: userAgent?.slice(0, 300) ?? null };
    await this.prisma.pushSubscription.upsert({
      where: { userId_endpoint: { userId: user.id, endpoint: dto.endpoint } },
      create: { userId: user.id, endpoint: dto.endpoint, ...data },
      update: data,
    });
  }

  async unsubscribe(user: AuthUser, endpoint: string): Promise<void> {
    await this.prisma.pushSubscription.deleteMany({ where: { userId: user.id, endpoint } });
  }

  async deviceCount(user: AuthUser): Promise<number> {
    return this.prisma.pushSubscription.count({ where: { userId: user.id } });
  }

  /** Every device of the user; a device the push service reports gone is deleted on the way. */
  async sendToUser(userId: string, message: PushMessage): Promise<SendOutcome> {
    const vapidDetails = this.vapid();
    const outcome: SendOutcome = { sent: 0, removed: 0, failed: 0 };
    if (!vapidDetails) return outcome;
    const devices = await this.prisma.pushSubscription.findMany({ where: { userId } });
    const payload = JSON.stringify(message);
    // High urgency: iOS otherwise may hold a push back until the phone wakes for something else.
    const options: RequestOptions = { vapidDetails, TTL: 60 * 60 * 12, urgency: 'high', timeout: 10_000 };
    for (const d of devices) {
      try {
        await sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, options);
        outcome.sent++;
      } catch (e) {
        if (e instanceof WebPushError && GONE.has(e.statusCode)) {
          await this.prisma.pushSubscription.deleteMany({ where: { id: d.id } });
          outcome.removed++;
        } else {
          outcome.failed++;
          const detail = e instanceof WebPushError ? `${e.statusCode} ${e.body}` : e instanceof Error ? e.message : String(e);
          this.logger.warn(`Push to ${new URL(d.endpoint).hostname} failed: ${detail}`);
        }
      }
    }
    return outcome;
  }
}
