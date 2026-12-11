import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class ReturnDto {
  /** Partial return of a non-serialized item; omitted returns the whole quantity. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'כמות חייבת להיות לפחות 1' })
  @Max(100_000)
  quantity?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  /**
   * The operator confirmed that units of this signature sitting in אפסון are credited too (the soldier is not coming
   * back for them). Closes those records and credits the whole signature; ignored when nothing is stored.
   */
  @IsOptional()
  @IsBoolean()
  includeStored?: boolean;

  /**
   * Admin only: lets the last armory item go while the soldier still holds אפסנאות equipment, and says why. Never needed
   * for anything else; ignored when nothing is holding the return back.
   */
  @IsOptional()
  @IsString()
  @MinLength(3, { message: 'נדרשת סיבה לעקיפה' })
  @MaxLength(300)
  qmOverrideReason?: string;
}
