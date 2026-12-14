/**
 * Push registration: any signed-in user registers their own devices and sees only their own; only push
 * services' endpoints are accepted; sending a test is the admin's alone. The VAPID keys are left unset here,
 * so the test send reaches nothing (see push.spec.ts for delivery).
 */
import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module';
import { useBodyParsers } from '../src/common/body-parsers';
import { appValidationPipe } from '../src/common/validation-pipe';
import { PrismaService } from '../src/prisma/prisma.service';
import { ownerExec } from './owner';

const HOME = '00000000-0000-4000-8000-000000008239';
const ADMIN = { username: 'e2e_push_admin', password: 'e2e-push-admin-123' };
const STAFF = { username: 'e2e_push_staff', password: 'e2e-push-staff-123' };
const DEVICE = { endpoint: 'https://web.push.apple.com/QGx-e2e-device', keys: { p256dh: 'BPk-e2e', auth: 'e2e-auth' } };

let app: NestExpressApplication;
const jars: Record<string, string> = {};

async function login(u: { username: string; password: string }): Promise<string> {
  const res = await request(app.getHttpServer()).post('/api/auth/login').send(u).expect(200);
  return (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
}
const http = (method: 'get' | 'post' | 'delete', url: string, jar: string) =>
  request(app.getHttpServer())[method](`/api${url}`).set('Cookie', jar);

beforeAll(async () => {
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>();
  useBodyParsers(app);
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(appValidationPipe());
  await app.init();
  const prisma = app.get(PrismaService);

  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_push_%'`);
  for (const [u, role] of [[ADMIN, 'admin'], [STAFF, 'logistics']] as const) {
    await prisma.user.create({
      data: { username: u.username, displayName: u.username, role, battalionId: HOME, passwordHash: bcrypt.hashSync(u.password, 12) },
    });
  }
  jars.admin = await login(ADMIN);
  jars.staff = await login(STAFF);
});

afterAll(async () => {
  await ownerExec(`DELETE FROM users WHERE username LIKE 'e2e_push_%'`);
  await app.close();
});

describe('push registration', () => {
  it('registers a device once, however often the browser sends it, and counts only the user’s own', async () => {
    await http('post', '/push/subscriptions', jars.staff).send(DEVICE).expect(204);
    await http('post', '/push/subscriptions', jars.staff).send(DEVICE).expect(204);
    expect((await http('get', '/push', jars.staff).expect(200)).body).toEqual({ publicKey: null, devices: 1 });
    expect((await http('get', '/push', jars.admin).expect(200)).body.devices).toBe(0);
  });

  it('refuses an endpoint that is not a push service', async () => {
    await http('post', '/push/subscriptions', jars.staff)
      .send({ ...DEVICE, endpoint: 'https://169.254.169.254/latest/meta-data' })
      .expect(400);
  });

  it('lets only an admin send a test, which reaches nothing without the VAPID keys', async () => {
    await http('post', '/push/test', jars.staff).expect(403);
    expect((await http('post', '/push/test', jars.admin).expect(200)).body).toEqual({ sent: 0, removed: 0, failed: 0 });
  });

  it('forgets a device on request', async () => {
    await http('delete', '/push/subscriptions', jars.staff).send({ endpoint: DEVICE.endpoint }).expect(204);
    expect((await http('get', '/push', jars.staff).expect(200)).body.devices).toBe(0);
  });
});
