import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class ReturnManyLineDto {
  @IsUUID()
  id!: string;

  /** Partial return of a non-serialized line; omitted returns what is not in אפסון. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  quantity?: number;
}

/** An item and the kit pieces that went out with it, credited together or not at all. */
export class ReturnManyDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ReturnManyLineDto)
  lines!: ReturnManyLineDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  /** Admin only, same meaning as on a single return. */
  @IsOptional()
  @IsString()
  @MinLength(3, { message: 'נדרשת סיבה לעקיפה' })
  @MaxLength(300)
  qmOverrideReason?: string;
}
