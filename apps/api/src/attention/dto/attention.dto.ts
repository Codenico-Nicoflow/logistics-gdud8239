import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class SetSerialDto {
  @IsUUID('4')
  signatureId!: string;

  @IsString()
  @MinLength(1, { message: 'יש להזין מסד' })
  @MaxLength(60)
  serial!: string;
}

export class AssignItemDto {
  @IsUUID('4')
  itemId!: string;

  /** Overrides the מסד the file had on the row (a typo fixed on the spot). */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  serial?: string;
}

export class ResolveConflictDto {
  @IsUUID('4')
  itemId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(60)
  serial!: string;

  /** Who really holds it, or absent for "nobody for now". */
  @IsOptional()
  @IsUUID('4')
  soldierId?: string;
}

export class StockItemDto {
  @IsUUID('4')
  itemId!: string;
}

export class StockSerialDto extends StockItemDto {
  @IsString()
  @MinLength(1, { message: 'יש להזין מסד' })
  @MaxLength(60)
  serial!: string;
}

export class DismissDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}
