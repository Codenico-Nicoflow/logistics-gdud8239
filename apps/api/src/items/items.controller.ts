import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { RequireDomain } from '../auth/decorators/domain.decorator';
import { InstanceStatus } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { ItemsService } from './items.service';
import { CreateItemDto } from './dto/create-item.dto';
import { UpdateItemDto } from './dto/update-item.dto';
import { SetInstanceStatusDto } from './dto/set-instance-status.dto';
import { CreateInstanceDto } from './dto/create-instance.dto';
import { ReplaceRepairedDto } from './dto/replace-repaired.dto';
import { ReorderItemsDto } from './dto/reorder-items.dto';
import { SetInstanceStockDto } from './dto/set-instance-stock.dto';

@RequireDomain('armory')
@Controller('items')
export class ItemsController {
  constructor(private readonly items: ItemsService) {}

  @Get()
  findAll(@Query('includeInactive') includeInactive?: string) {
    return this.items.findAll(includeInactive === 'true');
  }

  /** Declared before `:id` so "order" is not read as an id. */
  @Put('order')
  @Roles('admin')
  reorder(@Body() dto: ReorderItemsDto) {
    return this.items.reorder(dto);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.items.findOne(id);
  }

  @Get(':id/available')
  available(@Param('id') id: string, @Query('soldierId') soldierId?: string) {
    return this.items.availableInstances(id, soldierId);
  }

  @Post()
  @Roles('admin')
  create(@Body() dto: CreateItemDto) {
    return this.items.create(dto);
  }

  @Patch(':id')
  @Roles('admin')
  update(@Param('id') id: string, @Body() dto: UpdateItemDto) {
    return this.items.update(id, dto);
  }

  /** What blocks deletion, so the UI can explain before asking to confirm. */
  @Get(':id/deletion-check')
  @Roles('admin')
  deletionCheck(@Param('id') id: string) {
    return this.items.deletionCheck(id);
  }

  @Delete(':id')
  @Roles('admin')
  remove(@Param('id') id: string, @CurrentUser() actor: AuthUser) {
    return this.items.remove(id, actor.displayName);
  }

  @Post(':id/instances')
  @Roles('admin', 'logistics')
  addInstance(@Param('id') id: string, @Body() dto: CreateInstanceDto, @CurrentUser() actor: AuthUser) {
    return this.items.addInstance(id, dto, actor.displayName);
  }

  @Post(':id/replace-repaired')
  @Roles('admin', 'logistics')
  replaceRepaired(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplaceRepairedDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.items.replaceRepaired(id, dto, actor.displayName);
  }

  @Get(':id/replacements')
  replacements(@Param('id', ParseUUIDPipe) id: string) {
    return this.items.replacements(id);
  }

  @Patch('instances/:instanceId/stock')
  @Roles('admin')
  setInstanceStock(
    @Param('instanceId', ParseUUIDPipe) instanceId: string,
    @Body() body: SetInstanceStockDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.items.setInstanceStock(instanceId, body.inStock, actor.displayName);
  }

  @Patch('instances/:instanceId/status')
  @Roles('admin', 'logistics')
  setInstanceStatus(
    @Param('instanceId', ParseUUIDPipe) instanceId: string,
    @Body() body: SetInstanceStatusDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.items.setInstanceStatus(instanceId, body.status, actor.displayName, body.notes);
  }

  @Delete('instances/:instanceId')
  @Roles('admin')
  removeInstance(@Param('instanceId') instanceId: string) {
    return this.items.removeInstance(instanceId);
  }
}
