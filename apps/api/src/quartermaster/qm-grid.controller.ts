import { Body, Controller, Get, Param, Put, Query } from '@nestjs/common';
import { RequireDomain } from '../auth/decorators/domain.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequireModule } from '../modules/require-module.decorator';
import { SetRasapDto } from './dto/qm-rasap.dto';
import { QmGridService } from './qm-grid.service';

/** The tables built from signed forms. Same three gates as the rest of אפסנאות. */
@Controller('quartermaster')
@RequireModule('quartermaster')
@RequireDomain('quartermaster')
@Roles('admin', 'logistics')
export class QmGridController {
  constructor(private readonly grid: QmGridService) {}

  @Get('grid')
  gridOf(@Query('company') company: string) {
    return this.grid.grid(company ?? '');
  }

  @Get('rasaps')
  rasaps() {
    return this.grid.rasaps();
  }

  @Put('rasaps/:company')
  setRasap(@Param('company') company: string, @Body() dto: SetRasapDto) {
    return this.grid.setRasap(company, dto.soldierId);
  }
}
