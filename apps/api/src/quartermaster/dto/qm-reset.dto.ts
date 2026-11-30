import { IsString, MaxLength } from 'class-validator';

export class ResetQmDto {
  /** The confirmation phrase, typed by the admin. */
  @IsString()
  @MaxLength(40)
  confirm!: string;
}
