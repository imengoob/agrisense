import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  numberAttribute,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { forkJoin, map, merge } from 'rxjs';
import { filter } from 'rxjs/operators';
import { Api } from '../core/api';
import { METRIC_OPTIONS, METRICS, moistureState, timeAgo } from '../core/labels';
import { Loader } from '../core/loader';
import type { Metric } from '../core/models';
import { Realtime } from '../core/realtime';
import { Badge } from '../shared/badge';
import { ChartView } from '../shared/chart';
import { SoilCore } from '../shared/soil-core';
import { trendChart } from '../shared/trend';
import { RemoteState } from '../shared/ui';

@Component({
  imports: [RouterLink, Badge, ChartView, SoilCore, RemoteState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <app-state [loader]="view">
        @if (view.data(); as v) {
          <header class="head">
            <app-soil-core
              [value]="moisture()"
              [min]="v.zone.crop?.moistureMin ?? null"
              [max]="v.zone.crop?.moistureMax ?? null"
            />
            <div>
              <p>
                <a routerLink="/farms">{{ v.zone.farm?.name }}</a>
              </p>
              <h1>{{ v.zone.name }}</h1>
              <p class="muted">
                {{ v.zone.crop?.name ?? 'No crop' }} on {{ v.zone.soilType }} soil,
                {{ v.zone.areaM2.toLocaleString('en-US') }} m²
              </p>
              <p class="big num">{{ moisture() === null ? 'No current moisture' : moisture() + ' %' }}</p>
              @if (v.zone.crop; as c) {
                <p>{{ sentence() }} The optimal band is {{ c.moistureMin }} to {{ c.moistureMax }} %.</p>
              }
            </div>
          </header>
          <section class="panel stack">
            <div class="row spread">
              <h2>History</h2>
              <div class="row">
                <label class="sr-only" for="m">Measurement</label>
                <select id="m" (change)="metric.set($any($event.target).value)">
                  @for (m of metrics; track m.value) {
                    <option [value]="m.value">{{ m.label }}</option>
                  }
                </select>
                <label class="sr-only" for="d">Period</label>
                <select id="d" (change)="days.set(+$any($event.target).value)">
                  <option value="1">24 hours</option>
                  <option value="7" selected>7 days</option>
                  <option value="14">14 days</option>
                </select>
              </div>
            </div>
            <app-state
              [loader]="trend"
              [empty]="trend.data()?.points?.length === 0"
              emptyText="No reading of this kind in the period."
            >
              @if (trend.data(); as t) {
                <app-chart [data]="chart(t)" />
                <p class="muted small">Line: average. Band: lowest to highest reading of each interval.</p>
              }
            </app-state>
          </section>
          <div class="two">
            <section class="panel stack">
              <h2>Sensors</h2>
              <ul>
                @for (d of v.devices; track d.id) {
                  <li class="row spread">
                    <span
                      >{{ d.name }}<br /><span class="muted small">{{ ago(d.lastReadingAt) }}</span></span
                    ><span class="row"
                      ><b class="num">{{ d.lastReadingValue ?? '–' }} {{ unit(d.metric) }}</b
                      ><app-badge [kind]="d.status"
                    /></span>
                  </li>
                } @empty {
                  <li class="muted">No sensor in this zone. <a routerLink="/devices">Register one</a></li>
                }
              </ul>
            </section>
            <section class="panel stack">
              <h2>Recent incidents</h2>
              <ul>
                @for (i of v.incidents; track i.id) {
                  <li class="row spread">
                    <a [routerLink]="['/incidents', i.id]">{{ i.title }}</a><app-badge [kind]="i.status" />
                  </li>
                } @empty {
                  <li class="muted">No incident recorded.</li>
                }
              </ul>
            </section>
          </div>
        }
      </app-state>
    </div>
  `,
  styles: `
    .head {
      display: flex;
      gap: var(--s5);
      --core-height: 13rem;
    }
    .head app-soil-core {
      flex: none;
      width: 4.5rem;
    }
    .big {
      margin: var(--s3) 0 var(--s1);
      font-size: clamp(1.75rem, 1.2rem + 3vw, 3rem);
      font-weight: 700;
      line-height: 1;
      letter-spacing: -0.035em;
    }
    select {
      width: auto;
    }
    .two {
      display: grid;
      gap: var(--s5);
    }
    li {
      padding: var(--s3) 0;
      border-bottom: 1px solid var(--line);
    }
    li:last-child {
      border: 0;
    }
    @media (min-width: 64rem) {
      .two {
        grid-template-columns: 1fr 1fr;
      }
    }
  `,
})
export class ZonePage {
  private readonly api = inject(Api);
  readonly id = input.required({ transform: numberAttribute });
  protected readonly metrics = METRIC_OPTIONS;
  protected readonly metric = signal<Metric>('soil_moisture');
  protected readonly days = signal(7);
  protected readonly ago = timeAgo;
  protected readonly chart = trendChart;
  protected readonly unit = (m: Metric) => METRICS[m].unit;

  protected readonly view = new Loader(() =>
    forkJoin({
      zone: this.api.zones.get(this.id()),
      devices: this.api.devices.list({ zoneId: this.id() }).pipe(map((p) => p.data)),
      incidents: this.api.incidents({ zoneId: this.id(), pageSize: 6 }).pipe(map((p) => p.data)),
    }),
  );
  protected readonly trend = new Loader(() =>
    this.api.trend({
      zoneId: this.id(),
      metric: this.metric(),
      from: new Date(Date.now() - this.days() * 86_400_000).toISOString(),
    }),
  );
  protected readonly moisture = computed(() => {
    const values = (this.view.data()?.devices ?? [])
      .filter((d) => d.metric === 'soil_moisture' && d.status === 'online')
      .map((d) => d.lastReadingValue!);
    return values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;
  });
  protected readonly sentence = computed(() => {
    const crop = this.view.data()?.zone.crop;
    return {
      dry: 'The soil is too dry.',
      wet: 'The soil is too wet.',
      optimal: 'The soil is fine.',
      unknown: 'No soil probe is reporting.',
    }[moistureState(this.moisture(), crop?.moistureMin ?? null, crop?.moistureMax ?? null)];
  });

  constructor() {
    const live = inject(Realtime);
    effect(() => {
      this.id();
      untracked(this.view.reload);
    });
    effect(() => {
      this.id();
      this.metric();
      this.days();
      untracked(this.trend.reload);
    });
    live.readings$
      .pipe(
        filter((list) => list.some((r) => r.zoneId === this.id())),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.view.reloadSoon(3000));
    merge(live.incidents$, live.deviceStatus$)
      .pipe(
        filter((e) => e.zoneId === this.id()),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.view.reloadSoon(400));
    live.resumed$.pipe(takeUntilDestroyed()).subscribe(this.view.reload);
    inject(DestroyRef).onDestroy(() => {
      this.view.destroy();
      this.trend.destroy();
    });
  }
}
