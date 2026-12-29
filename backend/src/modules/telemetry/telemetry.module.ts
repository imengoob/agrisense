import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IncidentsModule } from '../incidents/incidents.module';
import { RulesModule } from '../rules/rules.module';
import { IngestionKey } from './ingestion-key.entity';
import { IngestionKeysService } from './ingestion-keys.service';
import { MonitorService } from './monitor.service';
import { IngestionRejection } from './rejection.entity';
import { IngestionKeysController, TelemetryController } from './telemetry.controller';
import { TelemetryService } from './telemetry.service';

@Module({
  imports: [TypeOrmModule.forFeature([IngestionKey, IngestionRejection]), IncidentsModule, RulesModule],
  controllers: [TelemetryController, IngestionKeysController],
  providers: [TelemetryService, IngestionKeysService, MonitorService],
})
export class TelemetryModule {}
