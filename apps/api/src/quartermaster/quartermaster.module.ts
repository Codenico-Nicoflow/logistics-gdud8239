import { Module } from '@nestjs/common';
import { QmCountsController } from './qm-counts.controller';
import { QmCountsService } from './qm-counts.service';
import { QmGridController } from './qm-grid.controller';
import { QmGridService } from './qm-grid.service';
import { QmFormsController } from './qm-forms.controller';
import { QmFormsService } from './qm-forms.service';
import { QuartermasterController } from './quartermaster.controller';
import { QuartermasterService } from './quartermaster.service';

@Module({
  controllers: [QuartermasterController, QmFormsController, QmGridController, QmCountsController],
  providers: [QuartermasterService, QmFormsService, QmGridService, QmCountsService],
  exports: [QuartermasterService, QmFormsService],
})
export class QuartermasterModule {}
