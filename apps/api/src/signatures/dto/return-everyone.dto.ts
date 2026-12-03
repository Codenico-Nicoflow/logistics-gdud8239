import { IsString, MaxLength, MinLength } from 'class-validator';

/** What the admin types to confirm. Said out loud in the screen, so it is a decision and not a click. */
export const RETURN_EVERYONE_PHRASE = 'זכה את כולם';

export class ReturnEveryoneDto {
  @IsString()
  @MaxLength(40)
  confirm!: string;

  /** Why: written into every movement the action creates and into the security log. */
  @IsString()
  @MinLength(3, { message: 'נדרשת סיבה' })
  @MaxLength(300)
  reason!: string;
}
