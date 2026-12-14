import { Type } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, ValidateNested } from 'class-validator';

class SubscriptionKeysDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  p256dh!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  auth!: string;
}

/** The shape of `PushSubscription.toJSON()` in the browser, sent as is. */
export class SubscribeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  endpoint!: string;

  @ValidateNested()
  @Type(() => SubscriptionKeysDto)
  keys!: SubscriptionKeysDto;
}

export class UnsubscribeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  endpoint!: string;
}
