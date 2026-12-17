import { IsIn, IsOptional, Matches } from 'class-validator';

const KINDS = ['INTAKE', 'ADD_TO_STOCK', 'ADD_INSTANCE', 'TO_REPAIR', 'FROM_REPAIR'] as const;

export class IntakeRecordsQueryDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;

  @IsOptional()
  @IsIn(KINDS)
  kind?: (typeof KINDS)[number];
}
