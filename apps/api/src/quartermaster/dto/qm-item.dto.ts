import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateQmItemDto {
  @IsString()
  @MinLength(1, { message: 'נדרש שם לפריט' })
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  unitOfMeasure?: string;

  @IsOptional()
  @IsBoolean()
  showInGrid?: boolean;

  /** The stock the item starts with, recorded as an opening movement rather than a typed number. */
  @IsOptional()
  @IsInt({ message: 'כמות לא חוקית' })
  @Min(0, { message: 'כמות לא חוקית' })
  @Max(1_000_000, { message: 'כמות לא חוקית' })
  openingQty?: number;
}

export class UpdateQmItemDto {
  @IsOptional()
  @IsString()
  @MinLength(1, { message: 'נדרש שם לפריט' })
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  unitOfMeasure?: string;

  @IsOptional()
  @IsBoolean()
  showInGrid?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class IntakeDto {
  @IsInt({ message: 'כמות לא חוקית' })
  @Min(1, { message: 'כמות לא חוקית' })
  @Max(1_000_000, { message: 'כמות לא חוקית' })
  quantity!: number;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class WriteOffDto {
  @IsInt({ message: 'כמות לא חוקית' })
  @Min(1, { message: 'כמות לא חוקית' })
  @Max(1_000_000, { message: 'כמות לא חוקית' })
  quantity!: number;

  @IsString()
  @MinLength(2, { message: 'נדרשת סיבה לגריעה' })
  @MaxLength(300)
  reason!: string;
}
