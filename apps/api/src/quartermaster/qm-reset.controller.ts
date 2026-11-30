import { Body, Controller, Get, Post } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireDomain } from '../auth/decorators/domain.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequireModule } from '../modules/require-module.decorator';
import { ResetQmDto } from './dto/qm-reset.dto';
import { QmResetService } from './qm-reset.service';

/** Admin only, behind the module like everything else of אפסנאות. */
@Controller('quartermaster/reset')
@RequireModule('quartermaster')
@RequireDomain('quartermaster')
@Roles('admin')
export class QmResetController {
  constructor(private readonly reset: QmResetService) {}

  @Get()
  preview() {
    return this.reset.preview();
  }

  @Post()
  run(@Body() dto: ResetQmDto, @CurrentUser() actor: AuthUser) {
    return this.reset.reset(dto.confirm, actor);
  }
}
