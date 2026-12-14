import { Body, Controller, Delete, Get, Headers, HttpCode, Post } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/auth.types';
import { Tier } from '../common/throttle-tiers';
import { SubscribeDto, UnsubscribeDto } from './dto/subscribe.dto';
import { PushService, type SendOutcome } from './push.service';

/**
 * Registering a device is open to every signed-in user: it only lets the server reach that user. What gets
 * sent, and to whom, is decided elsewhere; here only an admin's test of their own devices.
 */
@Controller('push')
export class PushController {
  constructor(private readonly push: PushService) {}

  @Get()
  async status(@CurrentUser() user: AuthUser): Promise<{ publicKey: string | null; devices: number }> {
    return { publicKey: this.push.publicKey(), devices: await this.push.deviceCount(user) };
  }

  @Post('subscriptions')
  @HttpCode(204)
  async subscribe(@Body() dto: SubscribeDto, @CurrentUser() user: AuthUser, @Headers('user-agent') ua?: string): Promise<void> {
    await this.push.subscribe(user, dto, ua);
  }

  @Delete('subscriptions')
  @HttpCode(204)
  async unsubscribe(@Body() dto: UnsubscribeDto, @CurrentUser() user: AuthUser): Promise<void> {
    await this.push.unsubscribe(user, dto.endpoint);
  }

  @Post('test')
  @Roles('admin')
  @Tier('heavy')
  @HttpCode(200)
  test(@CurrentUser() user: AuthUser): Promise<SendOutcome> {
    return this.push.sendToUser(user.id, { title: 'בדיקת התראות', body: 'אם זה הגיע — ההתראות עובדות במכשיר הזה.', url: '/system/notifications', tag: 'push-test' });
  }
}
