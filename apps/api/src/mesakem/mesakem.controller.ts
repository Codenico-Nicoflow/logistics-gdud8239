import { Tier } from '../common/throttle-tiers';
import { RequireDomain } from '../auth/decorators/domain.decorator';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { MesakemService } from './mesakem.service';
import { SaveMesakemDto } from './dto/save-mesakem.dto';
import { FinishDayDto } from './dto/finish-day.dto';
import type { AuthUser } from '../auth/auth.types';

@RequireDomain('armory')
@Controller('mesakem')
@Roles('admin', 'logistics')
export class MesakemController {
  constructor(private readonly mesakem: MesakemService) {}

  @Get('sheet')
  sheet(@Query('date') date: string) {
    return this.mesakem.sheet(date);
  }

  @Tier('heavy')
  @Get('export')
  async export(@Query('date') date: string, @Res() res: Response): Promise<void> {
    const { buffer, fileName } = await this.mesakem.exportExcel(date);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'no-store, private');
    res.send(buffer);
  }

  @Post()
  save(@Body() dto: SaveMesakemDto, @CurrentUser() actor: AuthUser) {
    return this.mesakem.save(dto.sessionDate, dto.lines, actor, dto.correctionReason);
  }

  @Post('finish-day')
  finishDay(@Body() dto: FinishDayDto, @CurrentUser() actor: AuthUser) {
    return this.mesakem.finishDay(dto.sessionDate, actor);
  }

  @Get('history')
  history() {
    return this.mesakem.history();
  }

  @Get('history/:id')
  snapshot(@Param('id', ParseUUIDPipe) id: string) {
    return this.mesakem.snapshot(id);
  }

  @Tier('heavy')
  @Get('history/:id/pdf')
  async snapshotPdf(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    const { buffer, fileName } = await this.mesakem.snapshotPdf(id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'no-store, private');
    res.send(buffer);
  }
}
