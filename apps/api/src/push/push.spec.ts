import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../prisma/prisma.service';
import { isPushEndpoint } from './push-endpoint';
import { PushService } from './push.service';

const sendNotification = vi.hoisted(() => vi.fn());
vi.mock('web-push', async (importOriginal) => {
  const real = await importOriginal<typeof import('web-push')>();
  return { ...real, sendNotification };
});
const { WebPushError } = await import('web-push');

describe('isPushEndpoint', () => {
  it.each([
    'https://web.push.apple.com/QGx',
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/x',
    'https://wns2-db5p.notify.windows.com/w/?token=x',
  ])('accepts the push service %s', (url) => expect(isPushEndpoint(url)).toBe(true));

  it.each([
    'http://web.push.apple.com/x',
    'https://web.push.apple.com:8443/x',
    'https://web.push.apple.com.evil.example/x',
    'https://user@fcm.googleapis.com/x',
    'https://169.254.169.254/latest/meta-data',
    'https://localhost/x',
    'not a url',
  ])('refuses %s, so the API never posts anywhere else', (url) => expect(isPushEndpoint(url)).toBe(false));
});

describe('PushService.sendToUser', () => {
  const devices = [
    { id: 'a', endpoint: 'https://web.push.apple.com/a', p256dh: 'k', auth: 'x' },
    { id: 'b', endpoint: 'https://fcm.googleapis.com/b', p256dh: 'k', auth: 'x' },
    { id: 'c', endpoint: 'https://fcm.googleapis.com/c', p256dh: 'k', auth: 'x' },
  ];
  const findMany = vi.fn();
  const deleteMany = vi.fn();
  const prisma = { pushSubscription: { findMany, deleteMany } } as unknown as PrismaService;
  const env: Record<string, string> = { VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: 'mailto:ops@example.org' };
  const config = { get: (k: string) => env[k] } as unknown as ConfigService;

  beforeEach(() => {
    vi.clearAllMocks();
    findMany.mockResolvedValue(devices);
  });

  it('removes a device the push service reports gone, counts other failures and keeps those rows', async () => {
    sendNotification
      .mockResolvedValueOnce({ statusCode: 201 })
      .mockRejectedValueOnce(new WebPushError('gone', 410, {}, '', devices[1].endpoint))
      .mockRejectedValueOnce(new WebPushError('busy', 503, {}, '', devices[2].endpoint));

    const out = await new PushService(prisma, config).sendToUser('u1', { title: 't', body: 'b' });

    expect(out).toEqual({ sent: 1, removed: 1, failed: 1 });
    expect(deleteMany).toHaveBeenCalledTimes(1);
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: 'b' } });
    expect(sendNotification.mock.calls[0][2]).toMatchObject({ urgency: 'high' });
  });

  it('sends nothing without the VAPID keys', async () => {
    const bare = { get: () => undefined } as unknown as ConfigService;
    const svc = new PushService(prisma, bare);
    expect(svc.publicKey()).toBeNull();
    expect(await svc.sendToUser('u1', { title: 't', body: 'b' })).toEqual({ sent: 0, removed: 0, failed: 0 });
    expect(sendNotification).not.toHaveBeenCalled();
  });
});
