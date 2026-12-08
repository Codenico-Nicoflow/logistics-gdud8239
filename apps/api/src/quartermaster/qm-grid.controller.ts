import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { RequireDomain } from '../auth/decorators/domain.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequireModule } from '../modules/require-module.decorator';
import { AddRasapDto } from './dto/qm-rasap.dto';
import { QmGridService } from './qm-grid.service';

/** The tables built from signed forms. Same three gates as the rest of אפסנאות. */
@Controller('quartermaster')
@RequireModule('quartermaster')
@RequireDomain('quartermaster')
@Roles('admin', 'logistics')
export class QmGridController {
  constructor(private readonly grid: QmGridService) {}

  @Get('grid')
  gridOf(@Query('company') company?: string) {
    return this.grid.grid(company ?? '');
  }

  @Get('rasaps')
  rasaps() {
    return this.grid.rasaps();
  }

  @Post('rasaps/:company')
  addRasap(@Param('company') company: string, @Body() dto: AddRasapDto) {
    return this.grid.addRasap(company, dto.soldierId);
  }

  @Delete('rasaps/:company/:soldierId')
  removeRasap(@Param('company') company: string, @Param('soldierId', ParseUUIDPipe) soldierId: string) {
    return this.grid.removeRasap(company, soldierId);
  }
}
