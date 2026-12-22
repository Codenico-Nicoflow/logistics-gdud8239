import { Module } from '@nestjs/common';
import { ArmoryOpenHoldingsController, BothWorldsOpenHoldingsController, QuartermasterOpenHoldingsController } from './open-holdings.controller';
import { OpenHoldingsService } from './open-holdings.service';

@Module({
  providers: [OpenHoldingsService],
  controllers: [ArmoryOpenHoldingsController, QuartermasterOpenHoldingsController, BothWorldsOpenHoldingsController],
})
export class OpenHoldingsModule {}
