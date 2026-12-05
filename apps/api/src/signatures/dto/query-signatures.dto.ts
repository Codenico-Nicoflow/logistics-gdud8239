import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationDto } from '../../common/pagination.dto';
import type { CompanyCode } from '../../companies/company-code';

export class QuerySignaturesDto extends PaginationDto {
  /** Free-text search across soldier name, מ.א. and serial. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  q?: string;

  @IsOptional()
  @IsString({ message: 'פלוגה לא חוקית' })
  @MaxLength(40, { message: 'פלוגה לא חוקית' })
  company?: CompanyCode;

  @IsOptional()
  @IsUUID('4')
  itemId?: string;

  /** Several item types at once, as a comma-separated list: who holds נגב or מאג. `itemId` is the one-item form. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.split(',').map((v) => v.trim()).filter(Boolean) : value))
  @IsArray()
  @ArrayMaxSize(30)
  @IsUUID('4', { each: true })
  itemIds?: string[];

  /** With several items: `any` holds at least one of them, `all` holds every one. */
  @IsOptional()
  @IsIn(['any', 'all'])
  match?: 'any' | 'all';

  @IsOptional()
  @IsUUID('4')
  soldierId?: string;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  includeReturned?: boolean;
}
