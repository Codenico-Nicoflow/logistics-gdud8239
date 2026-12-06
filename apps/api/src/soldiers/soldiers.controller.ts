import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { canUseDomain } from '../auth/domain-access';
import { RequireDomain } from '../auth/decorators/domain.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermission } from '../auth/decorators/permission.decorator';
import { ModulesService } from '../modules/modules.service';
import { PrismaService } from '../prisma/prisma.service';
import { qmKindsHeld } from '../quartermaster/armory-link';
import { SoldiersService } from './soldiers.service';
import { SoldierEraseService } from './soldier-erase.service';
import { EraseSoldierDto } from './dto/erase-soldier.dto';
import { CreateSoldierDto } from './dto/create-soldier.dto';
import { UpdateSoldierDto } from './dto/update-soldier.dto';
import { QuerySoldiersDto } from './dto/query-soldiers.dto';
import { SetEnlistedDto } from './dto/set-enlisted.dto';

@Controller('soldiers')
export class SoldiersController {
  constructor(
    private readonly soldiers: SoldiersService,
    private readonly erase: SoldierEraseService,
    private readonly prisma: PrismaService,
    private readonly modules: ModulesService,
  ) {}

  /**
   * The roster is shared by both worlds, but what a soldier holds in the armory is not: a user without the armory
   * gets the people, with no signature counts and no armory-holding filters. Enlistment (מחויל) is the battalion's, not the
   * armory's, so both worlds see it and both may change a single soldier's.
   */
  @Get()
  async findAll(@Query() query: QuerySoldiersDto, @CurrentUser() actor: AuthUser) {
    const inArmory = canUseDomain(actor, 'armory');
    const page = inArmory
      ? await this.soldiers.findAll(query, actor.companyScope)
      : await this.soldiers.findAll({ ...query, withOpenSignatures: undefined, holding: undefined }, actor.companyScope);
    // Each world counts only its own equipment: the armory's signatures for the armory, the אפסנאות holdings for
    // אפסנאות, so a search in one never shows what the other holds.
    const qm = canUseDomain(actor, 'quartermaster') ? await qmKindsHeld(this.prisma, this.modules, page.rows.map((r) => r.id)) : new Map<string, number>();
    return {
      ...page,
      rows: page.rows.map((r) => ({
        ...r,
        ...(inArmory ? {} : { openSignatureCount: 0 }),
        qmKindsHeld: qm.get(r.id) ?? 0,
      })),
    };
  }

  /** Admin only: how many soldiers חייל את כולם would enlist. Declared before `:id`. */
  @Get('enlist-all/preview')
  @Roles('admin')
  @RequireDomain('armory')
  enlistAllPreview() {
    return this.soldiers.enlistAllPreview();
  }

  @Post('enlist-all')
  @Roles('admin')
  @RequireDomain('armory')
  enlistAll() {
    return this.soldiers.enlistAll();
  }

  /** Declared before `:id`, or "receipt-hint" would be read as a soldier id. */
  @Get('receipt-hint')
  receiptHint(@Query('company') company: string, @CurrentUser() actor: AuthUser) {
    if (!company) throw new BadRequestException('חסרה פלוגה');
    return this.soldiers.receiptHint(company, actor.companyScope);
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @CurrentUser() actor: AuthUser) {
    const soldier = await this.soldiers.findOne(id, actor.companyScope);
    return canUseDomain(actor, 'armory') ? soldier : { ...soldier, signatures: [] };
  }

  /** Called by the UI before creating, to warn about a likely duplicate. */
  @Post('check-duplicates')
  @RequirePermission('soldiers', 'WRITE', ['logistics'])
  async checkDuplicates(@Body() dto: CreateSoldierDto, @CurrentUser() actor: AuthUser) {
    const found = await this.soldiers.findPossibleDuplicates(dto, actor.companyScope);
    return canUseDomain(actor, 'armory') ? found : found.map((s) => ({ ...s, openSignatureCount: 0 }));
  }

  @Post()
  @RequirePermission('soldiers', 'WRITE', ['logistics'])
  create(@Body() dto: CreateSoldierDto, @CurrentUser() actor: AuthUser) {
    return this.soldiers.create(dto, actor.companyScope);
  }

  @Patch(':id')
  @RequirePermission('soldiers', 'WRITE', ['logistics'])
  update(@Param('id') id: string, @Body() dto: UpdateSoldierDto, @CurrentUser() actor: AuthUser) {
    return this.soldiers.update(id, dto, actor.companyScope);
  }

  /** One soldier, for either world. Enlisting everyone at once stays admin only (`enlist-all`). */
  @Patch(':id/enlistment')
  @RequirePermission('soldiers', 'WRITE', ['logistics'])
  setEnlisted(@Param('id') id: string, @Body() dto: SetEnlistedDto, @CurrentUser() actor: AuthUser) {
    return this.soldiers.setEnlisted(id, dto.enlisted, actor.companyScope);
  }

  /** What erasing him would remove, shown before the admin types the phrase. */
  @Get(':id/erase-preview')
  @Roles('admin')
  erasePreview(@Param('id') id: string) {
    return this.erase.preview(id);
  }

  /** Erases the soldier and all his history. Admin only, not company-scoped, confirmed by a typed phrase. */
  @Post(':id/erase')
  @Roles('admin')
  eraseSoldier(@Param('id') id: string, @Body() dto: EraseSoldierDto, @CurrentUser() actor: AuthUser) {
    return this.erase.erase(id, dto.confirm, actor);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('soldiers', 'WRITE', ['logistics'])
  remove(@Param('id') id: string, @CurrentUser() actor: AuthUser) {
    return this.soldiers.remove(id, actor.companyScope);
  }
}
