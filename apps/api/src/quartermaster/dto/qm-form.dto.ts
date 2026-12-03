import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export class QmFormLineDto {
  @IsUUID('4', { message: 'מזהה פריט לא חוקי' })
  itemId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'כמות חייבת להיות לפחות 1' })
  @Max(100_000)
  quantity!: number;

  /** The `הערות` column the form keeps per line, e.g. "נלקח על ידי …" when someone collects for the רס"פ. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  lineNotes?: string;
}

/**
 * Everything the soldier holds after this form: the whole list, not a change on top of it. An empty list is a
 * return of everything he holds.
 */
export class CreateQmFormDto {
  @IsUUID('4', { message: 'מזהה חייל לא חוקי' })
  soldierId!: string;

  @IsArray()
  @ArrayMaxSize(200, { message: 'יותר מדי שורות בטופס' })
  @ValidateNested({ each: true })
  @Type(() => QmFormLineDto)
  lines!: QmFormLineDto[];

  /**
   * The soldier's drawn signature as a PNG data URL, checked for shape before it reaches the evidence row. Required
   * when the form hands him more than he held; a return needs none, as in the armory.
   */
  @IsOptional()
  @IsString()
  @Matches(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, { message: 'חתימה לא תקינה' })
  @MaxLength(400_000, { message: 'החתימה גדולה מדי' })
  signatureImage?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  /**
   * The soldier really holds more than the books say (מצבה is only what was recorded). Set by the screen after the
   * operator saw the warning: the stock is then raised by the shortfall, written as a קליטה with its reason, so the
   * books follow what is physically out instead of the issue being refused. Left out, a shortfall is a 409.
   */
  @IsOptional()
  @IsBoolean()
  raiseStock?: boolean;

  /** `מס קבלה`. Left out, it defaults to the soldier's armory number. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  receiptNo?: string;
}
