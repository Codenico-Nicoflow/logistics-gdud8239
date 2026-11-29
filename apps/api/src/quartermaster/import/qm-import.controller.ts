import { Body, Controller, ParseBoolPipe, Post, Query, BadRequestException } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth.types';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { RequireDomain } from '../../auth/decorators/domain.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { RequireModule } from '../../modules/require-module.decorator';
import { QmImportService } from './qm-import.service';

/** The Excel import. Admin only: it creates the catalog and every soldier's opening balance in one go. */
@Controller('quartermaster/import')
@RequireModule('quartermaster')
@RequireDomain('quartermaster')
@Roles('admin')
export class QmImportController {
  constructor(private readonly imports: QmImportService) {}

  /**
   * The workbook arrives as the raw request body (see `useBodyParsers`). Without `commit=true` it only reads the file
   * and answers with what the import would do.
   */
  @Post()
  run(@Body() body: unknown, @Query('commit', new ParseBoolPipe({ optional: true })) commit: boolean | undefined, @CurrentUser() actor: AuthUser) {
    if (!Buffer.isBuffer(body) || body.length === 0) throw new BadRequestException('לא נשלח קובץ');
    return commit ? this.imports.commit(body, actor) : this.imports.preview(body);
  }
}
