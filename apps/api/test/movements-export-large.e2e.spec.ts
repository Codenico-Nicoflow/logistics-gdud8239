/**
 * The movements report is streamed page by page, so it has to stay whole and in order across pages; the full workbook
 * lists only the recent movements, because it is built in memory and the log grows forever.
 */
import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { runAsBattalion } from '../src/tenancy/tenant-context';
import { ownerExec, ownerExecUnguarded } from './owner';

const B = '00000000-0000-4000-8000-0000000c0fa1';
const ADMIN = 'e2e_mx_admin';
const PASSWORD = 'e2e-mx-password-123';
const RECENT = 2_300;

let app: INestApplication;
let prisma: PrismaService;
let jar = '';

const download = async (url: string): Promise<ExcelJS.Workbook> => {
  const res = await request(app.getHttpServer())
    .get(`/api${url}`)
    .set('Cookie', jar)
    .buffer(true)
    .parse((response, done) => {
      const chunks: Buffer[] = [];
      response.on('data', (c: Buffer) => chunks.push(c));
      response.on('end', () => done(null, Buffer.concat(chunks)));
    })
    .expect(200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Uint8Array.from(res.body as Buffer).buffer);
  return wb;
};

/** The data rows of the movements sheet: those with a name in the soldier column and a time in the first. */
const dataRows = (wb: ExcelJS.Workbook): string[][] => {
  const ws = wb.getWorksheet('דוח תנועות יומי');
  const rows: string[][] = [];
  ws?.eachRow((row) => {
    const first = String(row.getCell(1).value ?? '');
    if (/^\d{2}:\d{2}$/.test(first)) rows.push([1, 2, 3, 6].map((c) => String(row.getCell(c).value ?? '')));
  });
  return rows;
};

async function cleanup(): Promise<void> {
  await ownerExecUnguarded(`DELETE FROM movements WHERE battalion_id = '${B}'`);
  for (const t of ['app_settings', 'security_events']) await ownerExec(`DELETE FROM ${t} WHERE battalion_id = '${B}'`);
  await ownerExec(`DELETE FROM users WHERE username = '${ADMIN}'`);
  await ownerExec(`DELETE FROM companies WHERE battalion_id = '${B}'`);
  await ownerExec(`DELETE FROM battalions WHERE id = '${B}'`);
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
  await ownerExec(`INSERT INTO battalions (id, name, number) VALUES ('${B}', 'E2E דוח', 'E2E-MX')`);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  await runAsBattalion(B, () => prisma.user.create({ data: { username: ADMIN, displayName: 'מנהל', passwordHash, battalionId: B, role: 'admin' } }));
  const res = await request(app.getHttpServer()).post('/api/auth/login').send({ username: ADMIN, password: PASSWORD }).expect(200);
  jar = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  // RECENT movements over the last two days (several pages), many sharing a timestamp, and five from a year ago.
  const insert = (count: number, when: string, tag: string) =>
    ownerExec(
      `INSERT INTO movements (id, battalion_id, action, soldier_name_snapshot, item_name_snapshot, serial_snapshot, quantity, occurred_at, performed_by_name_snapshot)
       SELECT gen_random_uuid()::text, '${B}', 'ניפוק', 'חייל ${tag}', 'M-4', '${tag}-' || n, 1, ${when}, 'מנהל' FROM generate_series(1, ${count}) n`,
    );
  await insert(RECENT, `now() - ((n / 3) || ' seconds')::interval - ((n % 2) || ' days')::interval`, 'new');
  await insert(5, `now() - interval '365 days'`, 'old');
});

afterAll(async () => {
  await cleanup();
  await app?.close();
});

describe('movements report', () => {
  it('streams every movement once, newest first, across pages, with its day bands and frozen header', async () => {
    const wb = await download('/movements/export/daily');
    const rows = dataRows(wb);
    const serials = rows.map((r) => r[3]);
    // The report lists serialized-item movements only when the item is one; snapshot-only rows are all kept.
    expect(rows.length).toBe(RECENT + 5);
    expect(new Set(serials).size).toBe(RECENT + 5);
    expect(serials.slice(-5).every((s) => s?.startsWith('old-'))).toBe(true);
    const ws = wb.getWorksheet('דוח תנועות יומי');
    expect(ws?.views[0]).toMatchObject({ state: 'frozen', ySplit: 7, rightToLeft: true });
    expect(String(ws?.getRow(7).getCell(3).value)).toBe('שם החייל');
    let bands = 0;
    ws?.eachRow((row) => {
      if (String(row.getCell(1).value ?? '').includes('תנועות (')) bands += 1;
    });
    expect(bands).toBeGreaterThanOrEqual(2);
  });

  it('honours the date filter', async () => {
    const from = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
    expect(dataRows(await download(`/movements/export/daily?from=${from}`))).toHaveLength(RECENT);
  });

  it('keeps only the recent movements in the full workbook', async () => {
    const rows = dataRows(await download('/excel/export'));
    expect(rows).toHaveLength(RECENT);
    expect(rows.some((r) => r[3]?.startsWith('old-'))).toBe(false);
  });
});
