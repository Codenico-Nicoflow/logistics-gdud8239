import { BattalionService } from '../battalion/battalion.service';
import { RequireDomain } from '../auth/decorators/domain.decorator';
import { Tier } from '../common/throttle-tiers';
import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { IssueFormsService } from './issue-forms.service';
import { CreateIssueFormDto } from './dto/create-issue-form.dto';
import { UpdateIssueFormDto } from './dto/update-issue-form.dto';
import { renderIssueForm, renderIssueFormBatch } from './issue-form.html';
import { CompaniesService } from '../companies/companies.service';
import { sendPdf, sendPrintPage } from '../common/print-page';
import { buildIssueFormsPdf } from './issue-form-pdf';
import type { AuthUser } from '../auth/auth.types';
import { BoundedIntPipe, OptionalUuidPipe } from '../common/pipes';

@RequireDomain('armory')
@Controller('issue-forms')
export class IssueFormsController {
  constructor(
    private readonly forms: IssueFormsService,
    private readonly companies: CompaniesService,
    private readonly battalion: BattalionService,
  ) {}

  // A 1008 carries a soldier's name, מ.א., phone and drawn signature. Reading one was open to any
  // logged-in user, and by id — so it needs the same roles as the חתימות screen it belongs to.
  @Get()
  @Roles('admin', 'logistics', 'viewer')
  findAll(
    @CurrentUser() actor: AuthUser,
    @Query('soldierId', new OptionalUuidPipe()) soldierId?: string,
    @Query('take', new BoundedIntPipe(1, 200, 'take')) take?: number,
    @Query('skip', new BoundedIntPipe(0, 100_000, 'skip')) skip?: number,
  ) {
    return this.forms.findAll({
      ...(soldierId ? { soldierId } : {}),
      ...(take ? { take } : {}),
      ...(skip ? { skip } : {}),
      scope: actor.companyScope,
    });
  }

  /** How many 1008s a company's print would hold, before the operator opens it. Declared before `:id`. */
  @Get('company-print/summary')
  @Roles('admin', 'logistics', 'viewer')
  async companySummary(@Query('company') company: string | undefined, @CurrentUser() actor: AuthUser) {
    const code = this.companyFor(company, actor);
    const { soldiers, forms, withoutForm } = await this.forms.latestFormsOfCompany(code);
    return { soldiers, forms: forms.length, withoutForm };
  }

  /**
   * Every holding soldier's latest 1008 of one company as a single document, one form per page, for the printed
   * file the company keeps. Same readers as printing one form.
   */
  @Tier('print')
  @Get('company-print')
  @Roles('admin', 'logistics', 'viewer')
  async printCompany(@Query('company') company: string | undefined, @CurrentUser() actor: AuthUser, @Res() res: Response): Promise<void> {
    const code = this.companyFor(company, actor);
    const { forms } = await this.forms.latestFormsOfCompany(code);
    if (forms.length === 0) throw new BadRequestException('אין טפסי 1008 להדפסה בפלוגה הזו');
    const names = await this.companies.nameByCode();
    const unit = await this.battalion.unit();
    const title = `טפסי 1008 · ${names.get(code) ?? code}`;
    sendPrintPage(res, (nonce) => renderIssueFormBatch(forms, unit, nonce, title, (c) => names.get(c)));
  }

  /** The company's 1008s as one PDF file: what a phone that cannot print a web page shares or saves. */
  @Tier('print')
  @Get('company-pdf')
  @Roles('admin', 'logistics', 'viewer')
  async pdfCompany(@Query('company') company: string | undefined, @CurrentUser() actor: AuthUser, @Res() res: Response): Promise<void> {
    const code = this.companyFor(company, actor);
    const { forms } = await this.forms.latestFormsOfCompany(code);
    if (forms.length === 0) throw new BadRequestException('אין טפסי 1008 להדפסה בפלוגה הזו');
    const names = await this.companies.nameByCode();
    const unit = await this.battalion.unit();
    const title = `טפסי 1008 · ${names.get(code) ?? code}`;
    sendPdf(res, await buildIssueFormsPdf(forms, unit, (c) => names.get(c), title), `1008-${code}.pdf`);
  }

  /** A company-scoped user may only ever ask for his own company. */
  private companyFor(company: string | undefined, actor: AuthUser): string {
    if (!company) throw new BadRequestException('חסרה פלוגה');
    if (actor.companyScope && company !== actor.companyScope) throw new ForbiddenException('אין לך הרשאה לפלוגה זו');
    return company;
  }

  @Get(':id')
  @Roles('admin', 'logistics', 'viewer')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthUser) {
    return this.forms.findOne(id, actor.companyScope);
  }

  /**
   * The printable form. Served as HTML rather than a PDF binary so Hebrew
   * lays out correctly without bundling a font and a bidi engine; the
   * browser's own print dialog produces the PDF.
   */
  @Tier('print')
  @Get(':id/print')
  @Roles('admin', 'logistics', 'viewer')
  async print(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthUser,
    @Res() res: Response,
  ): Promise<void> {
    const form = await this.forms.findOne(id, actor.companyScope);
    const companyName = (await this.companies.nameByCode()).get(form.companySnapshot);
    const unit = await this.battalion.unit();
    sendPrintPage(res, (nonce) => renderIssueForm(form, unit, nonce, companyName));
  }

  @Tier('print')
  @Get(':id/pdf')
  @Roles('admin', 'logistics', 'viewer')
  async pdf(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthUser, @Res() res: Response): Promise<void> {
    const form = await this.forms.findOne(id, actor.companyScope);
    const names = await this.companies.nameByCode();
    const unit = await this.battalion.unit();
    const title = `1008 — ${form.soldierNameSnapshot} — ${form.formNo}`;
    sendPdf(res, await buildIssueFormsPdf([form], unit, (c) => names.get(c), title), `1008-${form.formNo}.pdf`);
  }

  @Post()
  @Roles('admin', 'logistics')
  create(@Body() dto: CreateIssueFormDto, @CurrentUser() actor: AuthUser) {
    return this.forms.create(dto, actor);
  }

  @Patch(':id')
  @Roles('admin', 'logistics')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateIssueFormDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.forms.update(id, dto, actor);
  }

  /**
   * A real change to what's on a signed form — different מסד/item/quantity,
   * not just a header fix — returns whatever the new lines no longer cover
   * and signs a brand new 1008. See IssueFormsService#reissue for the WHY.
   */
  @Post(':id/reissue')
  @Roles('admin', 'logistics')
  reissue(
    @Param('id') id: string,
    @Body() dto: CreateIssueFormDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.forms.reissue(id, dto, actor);
  }

  /**
   * The same edit for a soldier whose equipment was recorded without any 1008 (an Excel import): there is no form
   * to start from, so the edit signs his first one.
   */
  @Post('soldier/:soldierId/reissue')
  @Roles('admin', 'logistics')
  reissueWithoutForm(
    @Param('soldierId') soldierId: string,
    @Body() dto: CreateIssueFormDto,
    @CurrentUser() actor: AuthUser,
  ) {
    if (dto.soldierId !== soldierId) throw new BadRequestException('לא ניתן להחליף טופס בין חיילים שונים');
    return this.forms.reissue(null, dto, actor);
  }
}
