import { BadRequestException, Body, Controller, ParseBoolPipe, Post, Query } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireDomain } from '../auth/decorators/domain.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ArmoryImportService } from './armory-import.service';

/** Sync the armory's holdings with the צלמ sheet. Admin only: it can issue and credit hundreds of signatures at once. */
@Controller('armory-import')
@RequireDomain('armory')
@Roles('admin')
export class ArmoryImportController {
  constructor(private readonly imports: ArmoryImportService) {}

  /** The workbook is the raw request body (see `useBodyParsers`). Without `commit=true` it only says what would happen. */
  @Post()
  run(
    @Body() body: unknown,
    @Query('commit', new ParseBoolPipe({ optional: true })) commit: boolean | undefined,
    @Query('createSoldiers', new ParseBoolPipe({ optional: true })) createSoldiers: boolean | undefined,
    @Query('fingerprint') fingerprint: string | undefined,
    @Query('confirm') confirm: string | undefined,
    @CurrentUser() actor: AuthUser,
  ) {
    if (!Buffer.isBuffer(body) || body.length === 0) throw new BadRequestException('לא נשלח קובץ');
    const options = { createSoldiers: createSoldiers ?? false };
    if (!commit) return this.imports.preview(body, options);
    // A commit is always of a plan that was shown: without its fingerprint nothing is written.
    if (!fingerprint) throw new BadRequestException('חסר מזהה של התצוגה המקדימה');
    return this.imports.commit(body, actor, options, fingerprint, confirm);
  }
}
