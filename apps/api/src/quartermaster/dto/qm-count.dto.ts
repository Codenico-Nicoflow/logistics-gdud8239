import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export class QmCountLineDto {
  @IsUUID('4', { message: 'מזהה פריט לא חוקי' })
  itemId!: string;

  @Type(() => Number)
  @IsInt({ message: 'כמות לא חוקית' })
  @Min(0, { message: 'כמות לא חוקית' })
  @Max(1_000_000, { message: 'כמות לא חוקית' })
  counted!: number;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

/** Only the items actually counted: a count of part of the shelf is a count. */
export class SaveQmCountDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'יש לספור לפחות פריט אחד' })
  @ArrayMaxSize(500, { message: 'יותר מדי שורות בספירה' })
  @ValidateNested({ each: true })
  @Type(() => QmCountLineDto)
  lines!: QmCountLineDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
