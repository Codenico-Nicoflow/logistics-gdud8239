import { Module } from '@nestjs/common';
import { QuartermasterController } from './quartermaster.controller';
import { QuartermasterService } from './quartermaster.service';

@Module({
  controllers: [QuartermasterController],
  providers: [QuartermasterService],
  exports: [QuartermasterService],
})
export class QuartermasterModule {}
