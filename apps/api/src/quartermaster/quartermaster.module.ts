import { Module } from '@nestjs/common';
import { QmFormsController } from './qm-forms.controller';
import { QmFormsService } from './qm-forms.service';
import { QuartermasterController } from './quartermaster.controller';
import { QuartermasterService } from './quartermaster.service';

@Module({
  controllers: [QuartermasterController, QmFormsController],
  providers: [QuartermasterService, QmFormsService],
  exports: [QuartermasterService, QmFormsService],
})
export class QuartermasterModule {}
