import { QmMovementKind } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsDate, IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { asDate } from '../../movements/dto/query-movements.dto';
import { PaginationDto } from '../../common/pagination.dto';

/** The אפסנאות movement report's filters. Dates read as whole Israeli days, like the armory's report. */
export class QueryQmLogDto extends PaginationDto {
  /** Free text across the item, who did it, the reason, and the soldier on the form. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  q?: string;

  @IsOptional()
  @IsEnum(QmMovementKind, { message: 'פעולה לא חוקית' })
  kind?: QmMovementKind;

  @IsOptional()
  @IsString({ message: 'פלוגה לא חוקית' })
  @MaxLength(40, { message: 'פלוגה לא חוקית' })
  company?: string;

  @IsOptional()
  @IsUUID('4')
  soldierId?: string;

  @IsOptional()
  @IsUUID('4')
  itemId?: string;

  @IsOptional()
  @Transform(asDate('from'))
  @IsDate({ message: 'תאריך התחלה לא תקין' })
  from?: Date;

  @IsOptional()
  @Transform(asDate('to'))
  @IsDate({ message: 'תאריך סיום לא תקין' })
  to?: Date;
}
