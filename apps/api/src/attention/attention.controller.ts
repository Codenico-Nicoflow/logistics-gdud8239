import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireDomain } from '../auth/decorators/domain.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { AttentionService } from './attention.service';
import { AssignItemDto, DismissDto, ResolveConflictDto, SetSerialDto, StockItemDto, StockSerialDto } from './dto/attention.dto';

/** דרוש טיפול: what an import left for a person to decide, and the actions that settle each item. */
@Controller('attention')
@RequireDomain('armory')
@Roles('admin', 'logistics')
export class AttentionController {
  constructor(private readonly attention: AttentionService) {}

  @Get()
  list() {
    return this.attention.list();
  }

  @Post('serial')
  setSerial(@Body() dto: SetSerialDto, @CurrentUser() actor: AuthUser) {
    return this.attention.setSerial(dto, actor);
  }

  @Post('issues/:id/assign')
  assign(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignItemDto, @CurrentUser() actor: AuthUser) {
    return this.attention.assign(id, dto, actor);
  }

  @Post('issues/:id/dismiss')
  dismiss(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DismissDto, @CurrentUser() actor: AuthUser) {
    return this.attention.dismiss(id, dto, actor);
  }

  @Post('stock/serial')
  addStockSerial(@Body() dto: StockSerialDto, @CurrentUser() actor: AuthUser) {
    return this.attention.addStockSerial(dto, actor);
  }

  @Post('stock/count-registered')
  countRegistered(@Body() dto: StockItemDto, @CurrentUser() actor: AuthUser) {
    return this.attention.countRegistered(dto, actor);
  }

  @Post('stock/align')
  @Roles('admin')
  alignStock(@Body() dto: StockItemDto, @CurrentUser() actor: AuthUser) {
    return this.attention.alignStock(dto, actor);
  }

  @Post('conflicts/resolve')
  resolveConflict(@Body() dto: ResolveConflictDto, @CurrentUser() actor: AuthUser) {
    return this.attention.resolveConflict(dto, actor);
  }
}
