import { Module } from '@nestjs/common';
import { SoldiersService } from './soldiers.service';
import { SoldiersController } from './soldiers.controller';
import { SoldierEraseService } from './soldier-erase.service';

@Module({
  providers: [SoldiersService, SoldierEraseService],
  controllers: [SoldiersController],
  exports: [SoldiersService],
})
export class SoldiersModule {}
