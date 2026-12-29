import { Controller, Get, Module, Query, StreamableFile } from '@nestjs/common';
import { ApiOkResponse, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Readable } from 'stream';
import { Endpoint } from '../../common/endpoint.decorator';
import { Scope, TenantScope } from '../../common/request-context';
import { Audited } from '../audit/audited.interceptor';
import { IncidentQuery } from '../incidents/incident.dto';
import {
  ExportReadingsQuery,
  OverviewDto,
  PeriodQuery,
  TrendDto,
  TrendQuery,
  WaterReportDto,
} from './analytics.dto';
import { AnalyticsService, resolvePeriod } from './analytics.service';

function csvFile(name: string, rows: AsyncGenerator<string>): StreamableFile {
  const day = new Date().toISOString().slice(0, 10);
  return new StreamableFile(Readable.from(rows, { objectMode: false }), {
    type: 'text/csv; charset=utf-8',
    disposition: `attachment; filename="agrisense-${name}-${day}.csv"`,
  });
}

const ApiCsv = () => (target: object, key: string, descriptor: PropertyDescriptor) => {
  ApiProduces('text/csv')(target, key, descriptor);
  ApiOkResponse({ description: 'CSV file', content: { 'text/csv': { schema: { type: 'string' } } } })(
    target,
    key,
    descriptor,
  );
};

@ApiTags('Analytics')
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('overview')
  @Endpoint({
    summary: 'Current state of the organization',
    description: 'Counters and one live summary per zone.',
  })
  overview(@Scope() scope: TenantScope): Promise<OverviewDto> {
    return this.analytics.overview(scope);
  }

  @Get('trends')
  @Endpoint({
    summary: 'Historical trend of a metric',
    description: 'The bucket size adapts to the period so that a chart never exceeds 180 points.',
    errors: [400],
  })
  trends(@Scope() scope: TenantScope, @Query() query: TrendQuery): Promise<TrendDto> {
    return this.analytics.trend(scope, query);
  }

  @Get('water')
  @Endpoint({
    summary: 'Water consumption and efficiency',
    description:
      'Consumption is measured. Savings are an estimate against a declared baseline; the formula and assumptions are part of the response.',
    errors: [400],
  })
  water(@Scope() scope: TenantScope, @Query() query: PeriodQuery): Promise<WaterReportDto> {
    return this.analytics.water(scope, query);
  }

  @Get('export/readings.csv')
  @Audited('data.exported', 'readings')
  @Endpoint({ summary: 'Export readings as CSV', description: 'Limited to 100,000 rows.', errors: [400] })
  @ApiCsv()
  exportReadings(@Scope() scope: TenantScope, @Query() query: ExportReadingsQuery): StreamableFile {
    resolvePeriod(query); // Fails before the response starts, while an error status can still be sent.
    return csvFile('readings', this.analytics.exportReadings(scope, query));
  }

  @Get('export/incidents.csv')
  @Audited('data.exported', 'incidents')
  @Endpoint({
    summary: 'Export incidents as CSV',
    description: 'Same filters as the incident list; pagination is ignored. Limited to 10,000 rows.',
    errors: [400],
  })
  @ApiCsv()
  exportIncidents(@Scope() scope: TenantScope, @Query() query: IncidentQuery): StreamableFile {
    return csvFile('incidents', this.analytics.exportIncidents(scope, query));
  }

  @Get('export/water.csv')
  @Audited('data.exported', 'water')
  @Endpoint({ summary: 'Export the water report as CSV', errors: [400] })
  @ApiCsv()
  exportWater(@Scope() scope: TenantScope, @Query() query: PeriodQuery): StreamableFile {
    resolvePeriod(query);
    return csvFile('water', this.analytics.exportWater(scope, query));
  }
}

@Module({ controllers: [AnalyticsController], providers: [AnalyticsService] })
export class AnalyticsModule {}
