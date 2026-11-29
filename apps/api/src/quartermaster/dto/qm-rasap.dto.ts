import { IsOptional, IsUUID, ValidateIf } from 'class-validator';

export class SetRasapDto {
  /** The company's new רס"פ, or null to leave the company without one. */
  @ValidateIf((_, v) => v !== null)
  @IsOptional()
  @IsUUID('4', { message: 'מזהה חייל לא חוקי' })
  soldierId!: string | null;
}
