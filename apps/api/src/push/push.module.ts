import { Global, Module } from '@nestjs/common';
import { PushController } from './push.controller';
import { PushService } from './push.service';

/** Global: whatever later decides a notification is due (a cron, a workflow) sends through it. */
@Global()
@Module({ providers: [PushService], controllers: [PushController], exports: [PushService] })
export class PushModule {}
