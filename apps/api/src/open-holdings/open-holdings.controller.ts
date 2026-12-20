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

  protected json(company?: unknown): Promise<OpenHoldingsReport> {
    return this.holdings.report(this.world, this.codeOf(company));
  }

  protected async pdfTo(res: Response, company?: unknown): Promise<void> {
    const code = this.codeOf(company);
    // A page is handed to one רס"פ, so it is always one company's: there is no combined file to ask for.
    if (!code) throw new BadRequestException('בחרו פלוגה: ה-PDF הוא לכל פלוגה בנפרד');
    const report = await this.holdings.report(this.world, code);
    sendPdf(res, await buildOpenHoldingsPdf(report, (await this.battalion.unit()).name), fileNameOf(report, 'pdf', israelToday()));
  }

  protected async xlsxTo(res: Response, company?: unknown): Promise<void> {
    const report = await this.holdings.report(this.world, this.codeOf(company));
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
  report(@Query('company') company?: string): Promise<OpenHoldingsReport> {
    return this.json(company);
  }

  @Tier('print')
  @Get('pdf')
  pdf(@Res() res: Response, @Query('company') company?: string): Promise<void> {
    return this.pdfTo(res, company);
  }

  @Tier('heavy')
  @Get('xlsx')
  xlsx(@Res() res: Response, @Query('company') company?: string): Promise<void> {
    return this.xlsxTo(res, company);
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
  report(@Query('company') company?: string): Promise<OpenHoldingsReport> {
    return this.json(company);
  }

  @Tier('print')
  @Get('pdf')
  pdf(@Res() res: Response, @Query('company') company?: string): Promise<void> {
    return this.pdfTo(res, company);
  }

  @Tier('heavy')
  @Get('xlsx')
  xlsx(@Res() res: Response, @Query('company') company?: string): Promise<void> {
    return this.xlsxTo(res, company);
  }
}
