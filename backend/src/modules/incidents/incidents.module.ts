import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RulesModule } from '../rules/rules.module';
import { User } from '../users/user.entity';
import { DetectionService } from './detection.service';
import { Incident, IncidentEvent } from './incident.entity';
import { IncidentsController } from './incidents.controller';
import { IncidentsService } from './incidents.service';

@Module({
  imports: [TypeOrmModule.forFeature([Incident, IncidentEvent, User]), RulesModule],
  controllers: [IncidentsController],
  providers: [IncidentsService, DetectionService],
  exports: [IncidentsService, DetectionService],
})
export class IncidentsModule {}
