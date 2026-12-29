import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { Api, Query } from '../core/api';
import { Feedback } from '../core/feedback';
import { messageOf } from '../core/http';
import { formatDate, formatNumber, METRIC_OPTIONS } from '../core/labels';
import { Loader } from '../core/loader';
import type { Metric } from '../core/models';
import { ChartData, ChartView } from '../shared/chart';
import { Icon } from '../shared/icon';
import { trendChart } from '../shared/trend';
import { Pager, RemoteState } from '../shared/ui';

const day = (d: Date) => d.toISOString().slice(0, 10);

@Component({
  imports: [ChartView, Icon, Pager, RemoteState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Water and trends</h1>
          <p>Everything on this page is computed from stored readings for the period you choose.</p>
        </div>
      </header>
      <form class="filters" (submit)="$event.preventDefault(); reload()">
        <div class="field">
          <label for="from">From</label
          ><input
            id="from"
            type="date"
            [value]="from()"
            [max]="to()"
            (change)="from.set($any($event.target).value); reload()"
          />
        </div>
        <div class="field">
          <label for="to">To</label
          ><input
            id="to"
            type="date"
            [value]="to()"
            [min]="from()"
            [max]="today"
            (change)="to.set($any($event.target).value); reload()"
          />
        </div>
        <div class="field">
          <label for="farm">Farm</label
          ><select id="farm" (change)="farmId.set($any($event.target).value); zoneId.set(''); reload()">
            <option value="">All farms</option>
            @for (f of farms.data()?.data; track f.id) {
              <option [value]="f.id">{{ f.name }}</option>
            }
          </select>
        </div>
        <div class="field">
          <label for="zone">Zone</label
          ><select id="zone" (change)="zoneId.set($any($event.target).value); reload()">
            <option value="">All zones</option>
            @for (z of zoneOptions(); track z.id) {
              <option [value]="z.id" [selected]="zoneId() === '' + z.id">{{ z.name }}</option>
            }
          </select>
        </div>
      </form>

      <section class="panel stack">
        <div class="row spread">
          <h2>Water use</h2>
          <button type="button" class="btn" (click)="download('water')">
            <app-icon name="download" />Export CSV
          </button>
        </div>
        <app-state
          [loader]="water"
          [empty]="water.data()?.zones?.length === 0"
          emptyText="No zone matches these filters."
        >
          @if (water.data(); as w) {
            <p class="lead">
              <b class="num">{{ number(w.totals.measuredLitres) }} L</b> measured.
              @if (w.totals.estimatedSavingPct !== null) {
                That is an estimated <b class="num">{{ abs(w.totals.estimatedSavingPct) }} %</b>
                {{ w.totals.estimatedSavingLitres >= 0 ? 'less' : 'more' }} than the declared baseline of
                {{ number(w.totals.baselineLitres) }} L.
              }
            </p>
            @if (w.daily.length) {
              <app-chart kind="bar" [data]="dailyChart()!" />
            }
            <table class="table">
              <caption class="sr-only">
                Water use by zone
              </caption>
              <thead>
                <tr>
                  <th>Zone</th>
                  <th class="right">Measured</th>
                  <th class="right">Per m² and day</th>
                  <th class="right">Estimated saving</th>
                  <th class="right">Time at optimal moisture</th>
                </tr>
              </thead>
              <tbody>
                @for (z of w.zones; track z.zoneId) {
                  <tr>
                    <td class="lead">
                      <strong>{{ z.zoneName }}</strong><br /><span class="muted small"
                        >{{ z.farmName }}, {{ number(z.observedHours) }} h observed</span
                      >
                    </td>
                    <td data-label="Measured" class="right num">{{ number(z.measuredLitres) }} L</td>
                    <td data-label="Per m² and day" class="right num">
                      {{ z.litresPerM2PerDay === null ? 'No data' : z.litresPerM2PerDay + ' L' }}
                    </td>
                    <td data-label="Estimated saving" class="right num">
                      {{
                        z.estimatedSavingLitres === null
                          ? 'No data'
                          : number(z.estimatedSavingLitres) + ' L (' + z.estimatedSavingPct + ' %)'
                      }}
                    </td>
                    <td data-label="Time at optimal moisture" class="right num">
                      {{ z.timeInOptimalBandPct === null ? 'No data' : z.timeInOptimalBandPct + ' %' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
            <details>
              <summary>How savings are estimated</summary>
              <p>{{ w.methodology.baseline }}</p>
              <p><strong>Formula.</strong> {{ w.methodology.formula }}</p>
              <p><strong>Units.</strong> {{ w.methodology.units }}</p>
              <ul>
                @for (a of w.methodology.assumptions; track a) {
                  <li>{{ a }}</li>
                }
              </ul>
            </details>
          }
        </app-state>
      </section>

      <section class="panel stack">
        <div class="row spread">
          <h2>Measurements</h2>
          <div class="row">
            <label class="sr-only" for="metric">Measurement</label>
            <select id="metric" (change)="metric.set($any($event.target).value); reloadMetric()">
              @for (m of metrics; track m.value) {
                <option [value]="m.value">{{ m.label }}</option>
              }
            </select>
            <button type="button" class="btn" (click)="download('readings')">
              <app-icon name="download" />Export CSV
            </button>
          </div>
        </div>
        <app-state
          [loader]="trend"
          [empty]="trend.data()?.points?.length === 0"
          emptyText="No reading in this period."
        >
          @if (trend.data(); as t) {
            <app-chart [data]="chart(t)" />
            <p class="muted small">Line: average. Band: lowest to highest reading of each interval.</p>
          }
        </app-state>
        <details (toggle)="$any($event.target).open && readings.reload()">
          <summary>Individual readings</summary>
          <app-state
            [loader]="readings"
            [empty]="readings.data()?.data?.length === 0"
            emptyText="No reading in this period."
          >
            <table class="table">
              <caption class="sr-only">
                Readings
              </caption>
              <thead>
                <tr>
                  <th>Sensor</th>
                  <th class="right">Value</th>
                  <th>Recorded</th>
                  <th>Arrived</th>
                </tr>
              </thead>
              <tbody>
                @for (r of readings.data()?.data; track r.id) {
                  <tr>
                    <td class="lead">{{ r.deviceName }}</td>
                    <td data-label="Value" class="right num">{{ r.value }} {{ r.unit }}</td>
                    <td data-label="Recorded" class="num">{{ date(r.recordedAt) }}</td>
                    <td data-label="Arrived">{{ r.isLate ? 'Late, ' + date(r.receivedAt) : 'In order' }}</td>
                  </tr>
                }
              </tbody>
            </table>
            <app-pager [page]="readings.data()" (go)="page.set($event); readings.reload()" />
          </app-state>
        </details>
      </section>
    </div>
  `,
  styles: `
    .lead {
      font-size: 1.0625rem;
    }
    p.lead b {
      font-size: 1.25rem;
      letter-spacing: -0.015em;
    }
    #metric {
      width: auto;
    }
    details p,
    details ul {
      max-width: 75ch;
      margin-top: var(--s2);
    }
    details li {
      margin-left: var(--s5);
      list-style: disc;
    }
    summary {
      padding: var(--s2) 0;
      color: var(--primary);
      font-weight: 650;
      cursor: pointer;
    }
    app-chart {
      --chart-height: 16rem;
    }
  `,
})
export class AnalyticsPage {
  private readonly api = inject(Api);
  private readonly feedback = inject(Feedback);
  protected readonly today = day(new Date());
  protected readonly from = signal(day(new Date(Date.now() - 7 * 86_400_000)));
  protected readonly to = signal(this.today);
  protected readonly farmId = signal('');
  protected readonly zoneId = signal('');
  protected readonly metric = signal<Metric>('soil_moisture');
  protected readonly page = signal(1);
  protected readonly metrics = METRIC_OPTIONS;
  protected readonly number = formatNumber;
  protected readonly date = formatDate;
  protected readonly chart = trendChart;
  protected readonly abs = Math.abs;

  protected readonly farms = new Loader(() => this.api.farms.list());
  private readonly zones = new Loader(() => this.api.zones.list());
  protected readonly water = new Loader(() => this.api.water(this.period()));
  protected readonly trend = new Loader(() => this.api.trend({ ...this.period(), metric: this.metric() }));
  protected readonly readings = new Loader(() =>
    this.api.readings({
      ...this.period(),
      farmId: null,
      metric: this.metric(),
      page: this.page(),
      pageSize: 15,
    }),
  );
  protected readonly zoneOptions = computed(() =>
    (this.zones.data()?.data ?? []).filter((z) => !this.farmId() || z.farmId === Number(this.farmId())),
  );
  protected readonly dailyChart = computed<ChartData | null>(() => {
    const w = this.water.data();
    const label = (iso: string) =>
      new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return (
      w && {
        labels: w.daily.map((d) => label(d.day)),
        values: w.daily.map((d) => d.litres),
        unit: 'L',
        name: 'Water per day',
      }
    );
  });

  constructor() {
    [this.farms, this.zones].forEach((l) => l.reload());
    this.reload();
    inject(DestroyRef).onDestroy(() =>
      [this.farms, this.zones, this.water, this.trend, this.readings].forEach((l) => l.destroy()),
    );
  }

  protected reload(): void {
    this.water.reload();
    this.reloadMetric();
  }
  protected reloadMetric(): void {
    this.page.set(1);
    this.trend.reload();
    if (this.readings.data()) this.readings.reload();
  }
  protected download(kind: 'water' | 'readings'): void {
    this.api
      .exportCsv(kind, { ...this.period(), ...(kind === 'readings' ? { metric: this.metric() } : {}) })
      .subscribe({
        next: () => this.feedback.success(kind === 'water' ? 'Water report exported' : 'Readings exported'),
        error: (e) => this.feedback.error(messageOf(e)),
      });
  }

  /** The end day is included. Cleared date inputs fall back to the server defaults. */
  private period(): Query {
    return {
      from: this.from() && `${this.from()}T00:00:00.000Z`,
      to: this.to() && `${this.to()}T23:59:59.999Z`,
      farmId: this.zoneId() ? null : this.farmId(),
      zoneId: this.zoneId(),
    };
  }
}
