import { BadRequestException, Body, Controller, Get, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { RequireDomain } from '../auth/decorators/domain.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { IntakeService } from './intake.service';
import { SubmitIntakeDto } from './dto/submit-intake.dto';
import { IntakeRecordsQueryDto } from './dto/intake-records-query.dto';

@RequireDomain('armory')
@Controller('intake')
@Roles('admin')
export class IntakeController {
  constructor(private readonly intake: IntakeService) {}

  @Post()
  submit(@Body() dto: SubmitIntakeDto, @CurrentUser() actor: AuthUser) {
    return this.intake.submit(dto, actor.displayName);
  }

  /** Read-only: which serial rows are already in stock, so the screen can ask what to do before submitting. */
  @Post('check')
  check(@Body() dto: SubmitIntakeDto) {
    return this.intake.checkDuplicates(dto);
  }

  /** The armory's stock log: קליטה, מסדים counted into מצבה, repairs. A date range, last 30 days when none is given. */
  @Get('records')
  @Roles('admin', 'logistics')
  records(@Query() q: IntakeRecordsQueryDto) {
    const to = q.to ?? new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
    const from = q.from ?? new Date(Date.now() - 30 * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
    if (from > to) throw new BadRequestException('תאריך ההתחלה אחרי תאריך הסיום');
    return this.intake.records(from, to, q.kind);
  }
}
