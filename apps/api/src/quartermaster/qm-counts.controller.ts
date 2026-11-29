import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireDomain } from '../auth/decorators/domain.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { BoundedIntPipe } from '../common/pipes';
import { RequireModule } from '../modules/require-module.decorator';
import { SaveQmCountDto } from './dto/qm-count.dto';
import { QmCountsService } from './qm-counts.service';

/** The מסכם and the ספירה of אפסנאות. Same three gates as the rest of it. */
@Controller('quartermaster')
@RequireModule('quartermaster')
@RequireDomain('quartermaster')
@Roles('admin', 'logistics')
export class QmCountsController {
  constructor(private readonly counts: QmCountsService) {}

  @Get('summary')
  summary() {
    return this.counts.summary();
  }

  @Post('counts')
  save(@Body() dto: SaveQmCountDto, @CurrentUser() actor: AuthUser) {
    return this.counts.save(dto, actor);
  }

  @Get('counts')
  list(@Query('take', new BoundedIntPipe(1, 200, 'take')) take?: number, @Query('skip', new BoundedIntPipe(0, 100_000, 'skip')) skip?: number) {
    return this.counts.list(take ?? 30, skip ?? 0);
  }

  @Get('counts/:id')
  one(@Param('id', ParseUUIDPipe) id: string) {
    return this.counts.one(id);
  }
}
