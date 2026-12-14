import { Global, Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { ArmoryDeadlinesService } from './armory-deadlines.service';
import { PeriodEndService } from './period-end.service';

/** Global: the מסכם, the counts, אפסנאות and the scheduled checks all notify through it. */
@Global()
@Module({ providers: [NotificationsService, ArmoryDeadlinesService, PeriodEndService], controllers: [NotificationsController], exports: [NotificationsService] })
export class NotificationsModule {}
