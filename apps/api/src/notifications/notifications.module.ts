import { Global, Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { ArmoryDeadlinesService } from './armory-deadlines.service';

/** Global: the מסכם, the counts, אפסנאות and the scheduled checks all notify through it. */
@Global()
@Module({ providers: [NotificationsService, ArmoryDeadlinesService], controllers: [NotificationsController], exports: [NotificationsService] })
export class NotificationsModule {}
