import { BadRequestException, Controller, ForbiddenException, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { canUseDomain } from '../auth/domain-access';
import type { AuthUser } from '../auth/auth.types';
import { RequireDomain } from '../auth/decorators/domain.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { BattalionService } from '../battalion/battalion.service';
import { Tier } from '../common/throttle-tiers';
import { israelToday } from '../common/israel-date';
import { sendPdf } from '../common/print-page';
import { RequireModule } from '../modules/require-module.decorator';
import { buildOpenHoldingsPdf } from './open-holdings-pdf';
import { buildBothWorldsPdf } from './open-holdings-both-pdf';
import { buildBothWorldsXlsx, buildOpenHoldingsXlsx } from './open-holdings-xlsx';
import { fileNameOf } from './open-holdings-labels';
import { OpenHoldingsService } from './open-holdings.service';
import type { CombinedOpenHoldings, OpenHoldingsReport, OpenHoldingsWorld } from './open-holdings.types';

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
  protected companyOf(company: unknown): string {
    if (company === undefined) return '';
    if (typeof company !== 'string') throw new BadRequestException('פלוגה אחת בלבד');
    return company.trim();
  }

  /** `soldierIds=a,b,c`: absent means everyone; present but empty means nobody (never silently the whole company). */
  protected selectionOf(raw: unknown): string[] | undefined {
    if (raw === undefined) return undefined;
    if (typeof raw !== 'string') throw new BadRequestException('רשימת חיילים לא תקינה');
    const ids = raw.split(',').map((x) => x.trim()).filter(Boolean);
    if (ids.length > MAX_SELECTED) throw new BadRequestException(`אפשר לבחור עד ${MAX_SELECTED} חיילים`);
    if (!ids.every((id) => UUID.test(id))) throw new BadRequestException('מזהה חייל לא תקין');
    return ids;
  }

  protected json(company?: unknown, soldierIds?: unknown): Promise<OpenHoldingsReport> {
    return this.holdings.report(this.world, this.companyOf(company), this.selectionOf(soldierIds));
  }

  protected async pdfTo(res: Response, company?: unknown, soldierIds?: unknown): Promise<void> {
    const code = this.companyOf(company);
    // A page is handed to one רס"פ, so it is always one company's: there is no combined file to ask for.
    if (!code) throw new BadRequestException('בחרו פלוגה: ה-PDF הוא לכל פלוגה בנפרד');
    const report = await this.holdings.report(this.world, code, this.selectionOf(soldierIds));
    sendPdf(res, await buildOpenHoldingsPdf(report, (await this.battalion.unit()).name), fileNameOf(report, 'pdf', israelToday()));
  }

  protected async xlsxTo(res: Response, company?: unknown, soldierIds?: unknown): Promise<void> {
    const report = await this.holdings.report(this.world, this.companyOf(company), this.selectionOf(soldierIds));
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

/**
 * Both worlds in one file, for someone who works in both. There is no JSON for it: the screen reads each world
 * from its own endpoint. The module and the armory are gated like the others; אפסנאות is checked here by hand, since a
 * route carries one domain. A user missing either world is refused outright, never handed a half-empty file.
 */
@Controller('reports/open-holdings/both')
@RequireModule('quartermaster')
@RequireDomain('armory')
@Roles('admin', 'logistics')
export class BothWorldsOpenHoldingsController extends OpenHoldingsBase {
  constructor(
    private readonly service: OpenHoldingsService,
    private readonly unit: BattalionService,
  ) {
    super(service, unit, 'armory');
  }

  private async load(user: AuthUser, company?: unknown, soldierIds?: unknown): Promise<CombinedOpenHoldings> {
    if (!canUseDomain(user, 'quartermaster')) throw new ForbiddenException('אין לך גישה לאפסנאות');
    return this.service.both(this.companyOf(company), this.selectionOf(soldierIds));
  }

  @Tier('print')
  @Get('pdf')
  async pdf(@CurrentUser() user: AuthUser, @Res() res: Response, @Query('company') company?: string, @Query('soldierIds') soldierIds?: string): Promise<void> {
    if (!this.companyOf(company)) throw new BadRequestException('בחרו פלוגה: ה-PDF הוא לכל פלוגה בנפרד');
    const both = await this.load(user, company, soldierIds);
    sendPdf(res, await buildBothWorldsPdf(both, (await this.unit.unit()).name), fileNameOf({ ...both.armory, world: 'armory' }, 'pdf', israelToday()).replace('-armory-', '-both-'));
  }

  @Tier('heavy')
  @Get('xlsx')
  async xlsx(@CurrentUser() user: AuthUser, @Res() res: Response, @Query('company') company?: string, @Query('soldierIds') soldierIds?: string): Promise<void> {
    const both = await this.load(user, company, soldierIds);
    const buffer = await buildBothWorldsXlsx(both, (await this.unit.unit()).name);
    res.setHeader('Content-Type', XLSX_MIME);
    res.setHeader('Content-Disposition', `attachment; filename="${fileNameOf(both.armory, 'xlsx', israelToday()).replace('-armory-', '-both-')}"`);
    res.setHeader('Cache-Control', 'no-store, private');
    res.end(buffer);
  }
}
