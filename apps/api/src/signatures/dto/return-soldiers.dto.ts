import { ArrayMaxSize, ArrayMinSize, IsArray, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class ReturnSoldierDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;

  /** Admin only: lets the last item out although אפסנאות still has equipment on the soldier. */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  qmOverrideReason?: string;
}

export class ReturnSoldiersDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  soldierIds!: string[];

  @IsString()
  @MinLength(3, { message: 'נדרשת סיבה' })
  @MaxLength(300)
  reason!: string;
}
