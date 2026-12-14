import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import type { QmFormKind } from '@prisma/client';
import type { Response } from 'express';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireDomain } from '../auth/decorators/domain.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { BattalionService } from '../battalion/battalion.service';
import { sendPdf, sendPrintPage } from '../common/print-page';
import { buildIssueFormsPdf } from '../issue-forms/issue-form-pdf';
import { BoundedIntPipe, OptionalUuidPipe } from '../common/pipes';
import { Tier } from '../common/throttle-tiers';
import { CompaniesService } from '../companies/companies.service';
import { renderIssueForm, renderIssueFormBatch, type FormForPrint, type SheetWording } from '../issue-forms/issue-form.html';
import { RequireModule } from '../modules/require-module.decorator';
import { CreateQmFormDto } from './dto/qm-form.dto';
import { QmFormsService } from './qm-forms.service';

const WORDING: Record<QmFormKind, SheetWording> = {
  ISSUE: {
    title: 'שובר ציוד אפסנאות',
    declaration: 'אני החתום מטה מאשר כי קיבלתי לידיי את הפריטים המפורטים לעיל, בדקתי אותם, וכי הם באחריותי עד להחזרתם לאפסנאות.',
  },
  UPDATE: {
    title: 'שובר ציוד אפסנאות · עדכון',
    declaration: 'אני החתום מטה מאשר כי הפריטים המפורטים לעיל הם מלוא הציוד שבאחריותי, וכי הם באחריותי עד להחזרתם לאפסנאות. טופס זה מחליף את הקודם.',
  },
  OPENING: {
    title: 'שובר ציוד אפסנאות · יתרת פתיחה',
    declaration: 'יתרת פתיחה: הציוד שהיה על שם החייל לפי הרישום הקודם, כפי שיובא למערכת. הטופס לא נחתם.',
  },
  RETURN: {
    title: 'שובר ציוד אפסנאות · החזרה',
    declaration: 'הציוד שהוחזר לאפסנאות נרשם בתנועות, וההחזרה אינה טעונה חתימה. הפריטים המפורטים לעיל, אם יש, הם הציוד שנשאר באחריות החייל.',
  },
};

/** The signed forms. Same three gates as the catalog; every role here may sign, since signing is the job. */
@Controller('quartermaster')
@RequireModule('quartermaster')
@RequireDomain('quartermaster')
@Roles('admin', 'logistics')
export class QmFormsController {
  constructor(
    private readonly forms: QmFormsService,
    private readonly companies: CompaniesService,
    private readonly battalion: BattalionService,
  ) {}

  @Get('soldiers/:soldierId/state')
  state(@Param('soldierId', ParseUUIDPipe) soldierId: string) {
    return this.forms.stateOf(soldierId);
  }

  @Post('forms')
  create(@Body() dto: CreateQmFormDto, @CurrentUser() actor: AuthUser) {
    return this.forms.create(dto, actor);
  }

  @Get('forms')
  list(
    @Query('soldierId', new OptionalUuidPipe()) soldierId?: string,
    @Query('take', new BoundedIntPipe(1, 200, 'take')) take?: number,
    @Query('skip', new BoundedIntPipe(0, 100_000, 'skip')) skip?: number,
  ) {
    return this.forms.findAll({ ...(soldierId ? { soldierId } : {}), take: take ?? 50, skip: skip ?? 0 });
  }

  /** How many forms a company's print would hold, before the operator opens it. Declared before `forms/:id`. */
  @Get('forms/company-print/summary')
  async companySummary(@Query('company') company: string | undefined) {
    if (!company) throw new BadRequestException('חסרה פלוגה');
    const { soldiers, forms, withoutForm } = await this.forms.latestFormsOfCompany(company);
    return { soldiers, forms: forms.length, withoutForm };
  }

  /**
   * Every holder's latest form of one company as a single document, one form per page, for the printed file the
   * company keeps. Declared before `forms/:id`, which would otherwise take "company-print" for an id.
   */
  @Tier('print')
  @Get('forms/company-print')
  async printCompany(@Query('company') company: string | undefined, @Res() res: Response): Promise<void> {
    const { sheets, unit, title, names } = await this.companyBatch(company);
    sendPrintPage(res, (nonce) => renderIssueFormBatch(sheets, unit, nonce, title, (c) => names.get(c), (f) => WORDING[(f as FormForPrint & { kind: QmFormKind }).kind]));
  }

  /** The same batch as one PDF file, for a phone that cannot print a web page. */
  @Tier('print')
  @Get('forms/company-pdf')
  async pdfCompany(@Query('company') company: string | undefined, @Res() res: Response): Promise<void> {
    const { sheets, unit, title, names } = await this.companyBatch(company);
    sendPdf(res, await buildIssueFormsPdf(sheets, unit, (c) => names.get(c), title, (f) => WORDING[(f as FormForPrint & { kind: QmFormKind }).kind]), `qm-${company}.pdf`);
  }

  private async companyBatch(company: string | undefined) {
    if (!company) throw new BadRequestException('חסרה פלוגה');
    const { forms } = await this.forms.latestFormsOfCompany(company);
    if (forms.length === 0) throw new BadRequestException('אין טפסי אפסנאות להדפסה בפלוגה הזו');
    const names = await this.companies.nameByCode();
    const unit = await this.battalion.unit();
    const sheets = forms.map((f) => ({ ...f, issuerPersonalNumber: null, lines: f.lines.map((l) => ({ ...l, serialSnapshot: null })) }));
    return { sheets, unit, names, title: `טפסי אפסנאות · ${names.get(company) ?? company}` };
  }

  @Get('forms/:id')
  one(@Param('id', ParseUUIDPipe) id: string) {
    return this.forms.findOne(id);
  }

  /** The printable sheet: the same layout as the 1008, with the wording of what this form did. */
  @Tier('print')
  @Get('forms/:id/print')
  async print(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    const form = await this.forms.findOne(id);
    const companyName = (await this.companies.nameByCode()).get(form.companySnapshot);
    const unit = await this.battalion.unit();
    sendPrintPage(res, (nonce) =>
      renderIssueForm(
        {
          ...form,
          issuerPersonalNumber: null,
          lines: form.lines.map((l) => ({ ...l, serialSnapshot: null })),
        },
        unit,
        nonce,
        companyName,
        WORDING[form.kind],
      ),
    );
  }

  /** The same sheet as a PDF file, for a phone that cannot print a web page. */
  @Tier('print')
  @Get('forms/:id/pdf')
  async pdf(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    const form = await this.forms.findOne(id);
    const names = await this.companies.nameByCode();
    const unit = await this.battalion.unit();
    const wording = WORDING[form.kind];
    const sheet = { ...form, issuerPersonalNumber: null, lines: form.lines.map((l) => ({ ...l, serialSnapshot: null })) };
    sendPdf(res, await buildIssueFormsPdf([sheet], unit, (c) => names.get(c), wording.title, wording), `qm-${form.id}.pdf`);
  }
}
