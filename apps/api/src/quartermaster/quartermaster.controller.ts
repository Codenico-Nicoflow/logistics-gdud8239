import { Body, Controller, Get, Param, ParseBoolPipe, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireDomain } from '../auth/decorators/domain.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequireModule } from '../modules/require-module.decorator';
import { CreateQmItemDto, IntakeDto, UpdateQmItemDto, WriteOffDto } from './dto/qm-item.dto';
import { QueryQmLogDto } from './dto/query-qm-log.dto';
import { QuartermasterService } from './quartermaster.service';

/**
 * אפסנאות's catalog and stock. Three gates, each doing one job: the module (is it on for this battalion), the
 * domain (is this logistics user in אפסנאות) and the role (admin edits the catalog; logistics receives and writes off).
 * `@Roles` rather than the permission matrix on purpose: access here is the account's own flags, not an editable table.
 */
@Controller('quartermaster')
@RequireModule('quartermaster')
@RequireDomain('quartermaster')
@Roles('admin', 'logistics')
export class QuartermasterController {
  constructor(private readonly quartermaster: QuartermasterService) {}

  @Get('items')
  list(@Query('includeInactive', new ParseBoolPipe({ optional: true })) includeInactive?: boolean) {
    return this.quartermaster.list(includeInactive ?? false);
  }

  @Roles('admin')
  @Post('items')
  create(@Body() dto: CreateQmItemDto, @CurrentUser() actor: AuthUser) {
    return this.quartermaster.create(dto, actor);
  }

  @Roles('admin')
  @Patch('items/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateQmItemDto) {
    return this.quartermaster.update(id, dto);
  }

  @Post('items/:id/intake')
  intake(@Param('id', ParseUUIDPipe) id: string, @Body() dto: IntakeDto, @CurrentUser() actor: AuthUser) {
    return this.quartermaster.intake(id, dto, actor);
  }

  @Post('items/:id/write-off')
  writeOff(@Param('id', ParseUUIDPipe) id: string, @Body() dto: WriteOffDto, @CurrentUser() actor: AuthUser) {
    return this.quartermaster.writeOff(id, dto, actor);
  }

  /** The report: every movement, filterable, paginated. `movements` below stays the per-item history. */
  @Get('log')
  log(@Query() query: QueryQmLogDto) {
    return this.quartermaster.log(query);
  }

  @Get('movements')
  movements(
    @Query('itemId', new ParseUUIDPipe({ optional: true })) itemId?: string,
    @Query('take', new ParseIntPipe({ optional: true })) take?: number,
  ) {
    return this.quartermaster.movements(itemId, Math.min(Math.max(take ?? 100, 1), 500));
  }
}
