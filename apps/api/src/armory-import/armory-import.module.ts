import { Module } from '@nestjs/common';
import { SignaturesModule } from '../signatures/signatures.module';
import { SnapshotsModule } from '../snapshots/snapshots.module';
import { ArmoryImportController } from './armory-import.controller';
import { ArmoryImportService } from './armory-import.service';

@Module({
  imports: [SignaturesModule, SnapshotsModule],
  controllers: [ArmoryImportController],
  providers: [ArmoryImportService],
})
export class ArmoryImportModule {}
