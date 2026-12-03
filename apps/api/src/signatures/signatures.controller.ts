import { Tier } from '../common/throttle-tiers';
import { RequireDomain } from '../auth/decorators/domain.decorator';
import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { SignaturesService } from './signatures.service';
import { IssueDto } from './dto/issue.dto';
import { ReturnDto } from './dto/return.dto';
import { ReturnSoldierDto, ReturnSoldiersDto } from './dto/return-soldiers.dto';
import { ReturnEveryoneDto } from './dto/return-everyone.dto';
import { QuerySignaturesDto } from './dto/query-signatures.dto';
import type { AuthUser } from '../auth/auth.types';

@RequireDomain('armory')
@Controller('signatures')
export class SignaturesController {
  constructor(private readonly signatures: SignaturesService) {}

  // Not SHLISHUT/SAMGAD/COMPANY_CMDR: this screen (and its דרוש טיפול filter)
  // belongs to the original admin/logistics/viewer access model, unchanged
  // since before the reserve-duty roles existed.
  @Get()
  @Roles('admin', 'logistics', 'viewer')
  findAll(@Query() query: QuerySignaturesDto) {
    return this.signatures.findAll(query);
  }

  /** חתימות as the screen shows it: one row per soldier, items nested. */
  @Get('holders')
  @Roles('admin', 'logistics', 'viewer')
  holders(@Query() query: QuerySignaturesDto) {
    return this.signatures.holders(query);
  }

  /** ניפוק */
  @Post('issue')
  @Roles('admin', 'logistics')
  issue(@Body() dto: IssueDto, @CurrentUser() actor: AuthUser) {
    return this.signatures.issue(dto, actor);
  }

  /** What crediting everyone would touch. Declared before `:id/...` routes so the words are not read as an id. */
  @Get('return-everyone/preview')
  @Roles('admin')
  returnEveryonePreview() {
    return this.signatures.returnEveryonePreview();
  }

  /** זכה את כולם: admin only, typed phrase and a reason. */
  @Post('return-everyone')
  @Roles('admin')
  returnEveryone(@Body() dto: ReturnEveryoneDto, @CurrentUser() actor: AuthUser) {
    return this.signatures.returnEveryone(dto, actor);
  }

  /** Declared before `:id/...` too. Admin: a hand-picked set of soldiers. */
  @Post('return-soldiers')
  @Roles('admin')
  returnSoldiers(@Body() dto: ReturnSoldiersDto, @CurrentUser() actor: AuthUser) {
    return this.signatures.returnSoldiers(dto, actor);
  }

  /** זכה את כל הציוד of one soldier: admin and logistics. */
  @Post('soldier/:soldierId/return-all')
  @Roles('admin', 'logistics')
  returnSoldier(@Param('soldierId') soldierId: string, @Body() dto: ReturnSoldierDto, @CurrentUser() actor: AuthUser) {
    return this.signatures.returnSoldier(soldierId, dto, actor);
  }

  /** זיכוי */
  @Post(':id/return')
  @Roles('admin', 'logistics')
  return(
    @Param('id') id: string,
    @Body() dto: ReturnDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.signatures.return(id, dto, actor);
  }
}
