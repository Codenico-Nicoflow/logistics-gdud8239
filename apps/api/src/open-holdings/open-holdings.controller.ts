import { BadRequestException, Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { RequireDomain } from '../auth/decorators/domain.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { BattalionService } from '../battalion/battalion.service';
import { Tier } from '../common/throttle-tiers';
import { israelToday } from '../common/israel-date';
import { sendPdf } from '../common/print-page';
import { RequireModule } from '../modules/require-module.decorator';
import { buildOpenHoldingsPdf } from './open-holdings-pdf';
import { buildOpenHoldingsXlsx } from './open-holdings-xlsx';
import { fileNameOf } from './open-holdings-labels';
import { OpenHoldingsService } from './open-holdings.service';
import type { OpenHoldingsReport, OpenHoldingsWorld } from './open-holdings.types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The list rides in the link, so it is capped well under what a URL can carry. */
const MAX_SELECTED = 150;
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

class OpenHoldingsBase {
  constructor(
    protected readonly holdings: OpenHoldingsService,
    protected readonly battalion: BattalionService,
    private readonly world: OpenHoldingsWorld,
  ) {}

  /** `?company=a&company=b` arrives as an array: refused, rather than reaching the query as something it is not. */
  private codeOf(company: unknown): string {
    if (company === undefined) return '';
    if (typeof company !== 'string') throw new BadRequestException('פלוגה אחת בלבד');
    return company.trim();
  }

  /** `soldierIds=a,b,c`: absent means everyone; present but empty means nobody (never silently the whole company). */
  private idsOf(raw: unknown): string[] | undefined {
    if (raw === undefined) return undefined;
    if (typeof raw !== 'string') throw new BadRequestException('רשימת חיילים לא תקינה');
    const ids = raw.split(',').map((x) => x.trim()).filter(Boolean);
    if (ids.length > MAX_SELECTED) throw new BadRequestException(`אפשר לבחור עד ${MAX_SELECTED} חיילים`);
    if (!ids.every((id) => UUID.test(id))) throw new BadRequestException('מזהה חייל לא תקין');
    return ids;
  }

  protected json(company?: unknown, soldierIds?: unknown): Promise<OpenHoldingsReport> {
    return this.holdings.report(this.world, this.codeOf(company), this.idsOf(soldierIds));
  }

  protected async pdfTo(res: Response, company?: unknown, soldierIds?: unknown): Promise<void> {
    const code = this.codeOf(company);
    // A page is handed to one רס"פ, so it is always one company's: there is no combined file to ask for.
    if (!code) throw new BadRequestException('בחרו פלוגה: ה-PDF הוא לכל פלוגה בנפרד');
    const report = await this.holdings.report(this.world, code, this.idsOf(soldierIds));
    sendPdf(res, await buildOpenHoldingsPdf(report, (await this.battalion.unit()).name), fileNameOf(report, 'pdf', israelToday()));
  }

  protected async xlsxTo(res: Response, company?: unknown, soldierIds?: unknown): Promise<void> {
    const report = await this.holdings.report(this.world, this.codeOf(company), this.idsOf(soldierIds));
    const buffer = await buildOpenHoldingsXlsx(report, (await this.battalion.unit()).name);
    res.setHeader('Content-Type', XLSX_MIME);
    res.setHeader('Content-Disposition', `attachment; filename="${fileNameOf(report, 'xlsx', israelToday())}"`);
    res.setHeader('Cache-Control', 'no-store, private');
    res.end(buffer);
  }
}

/** Two controllers, not one with a world parameter: each world carries its own domain gate (and אפסנאות its module). */
@Controller('reports/open-holdings/armory')
@RequireDomain('armory')
@Roles('admin', 'logistics')
export class ArmoryOpenHoldingsController extends OpenHoldingsBase {
  constructor(holdings: OpenHoldingsService, battalion: BattalionService) {
    super(holdings, battalion, 'armory');
  }

  @Get()
  report(@Query('company') company?: string, @Query('soldierIds') soldierIds?: string): Promise<OpenHoldingsReport> {
    return this.json(company, soldierIds);
  }

  @Tier('print')
  @Get('pdf')
  pdf(@Res() res: Response, @Query('company') company?: string, @Query('soldierIds') soldierIds?: string): Promise<void> {
    return this.pdfTo(res, company, soldierIds);
  }

  @Tier('heavy')
  @Get('xlsx')
  xlsx(@Res() res: Response, @Query('company') company?: string, @Query('soldierIds') soldierIds?: string): Promise<void> {
    return this.xlsxTo(res, company, soldierIds);
  }
}

@Controller('reports/open-holdings/quartermaster')
@RequireModule('quartermaster')
@RequireDomain('quartermaster')
@Roles('admin', 'logistics')
export class QuartermasterOpenHoldingsController extends OpenHoldingsBase {
  constructor(holdings: OpenHoldingsService, battalion: BattalionService) {
    super(holdings, battalion, 'quartermaster');
  }

  @Get()
  report(@Query('company') company?: string, @Query('soldierIds') soldierIds?: string): Promise<OpenHoldingsReport> {
    return this.json(company, soldierIds);
  }

  @Tier('print')
  @Get('pdf')
  pdf(@Res() res: Response, @Query('company') company?: string, @Query('soldierIds') soldierIds?: string): Promise<void> {
    return this.pdfTo(res, company, soldierIds);
  }

  @Tier('heavy')
  @Get('xlsx')
  xlsx(@Res() res: Response, @Query('company') company?: string, @Query('soldierIds') soldierIds?: string): Promise<void> {
    return this.xlsxTo(res, company, soldierIds);
  }
}
