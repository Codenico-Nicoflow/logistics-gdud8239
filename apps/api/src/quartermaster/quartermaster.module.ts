import { Module } from '@nestjs/common';
import { QmGridController } from './qm-grid.controller';
import { QmGridService } from './qm-grid.service';
import { QmFormsController } from './qm-forms.controller';
import { QmFormsService } from './qm-forms.service';
import { QuartermasterController } from './quartermaster.controller';
import { QuartermasterService } from './quartermaster.service';

@Module({
  controllers: [QuartermasterController, QmFormsController, QmGridController],
  providers: [QuartermasterService, QmFormsService, QmGridService],
  exports: [QuartermasterService, QmFormsService],
})
export class QuartermasterModule {}
