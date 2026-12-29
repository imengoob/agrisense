import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { forkJoin, merge } from 'rxjs';
import { Api } from '../core/api';
import { formatNumber, headline, moistureState, timeAgo } from '../core/labels';
import { Loader } from '../core/loader';
import type { ZoneOverview } from '../core/models';
import { Realtime } from '../core/realtime';
import { Badge } from '../shared/badge';
import { SoilCore } from '../shared/soil-core';
import { RemoteState } from '../shared/ui';

@Component({
  imports: [RouterLink, SoilCore, Badge, RemoteState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <app-state [loader]="view">
        @if (view.data(); as v) {
          <header>
            <h1>{{ title() }}</h1>
            <p class="facts">
              <span
                ><b class="num">{{ v.overview.devices.online }} of {{ v.overview.devices.total }}</b> sensors
                reporting</span
              >
              <span
                ><b class="num">{{ v.overview.incidents.open + v.overview.incidents.acknowledged }}</b> active
                incidents</span
              >
              <span
                ><b class="num">{{ number(v.overview.waterLast24hLitres) }} L</b> of water in 24 hours</span
              >
            </p>
          </header>
          <div class="columns">
            <section aria-labelledby="fields">
              <h2 id="fields" class="sr-only">Zones</h2>
              @for (farm of farms(); track farm.id) {
                <div class="farm">
                  <h3>{{ farm.name }}</h3>
                  <ul class="zones">
                    @for (z of farm.zones; track z.id) {
                      <li [class.alert]="z.activeIncidents > 0">
                        <app-soil-core [value]="z.soilMoisture" [min]="z.moistureMin" [max]="z.moistureMax" />
                        <div class="zone">
                          <a [routerLink]="['/zones', z.id]">{{ z.name }}</a>
                          <p class="muted small">{{ z.cropName ?? 'No crop' }}</p>
                          <p class="moisture num">
                            {{ z.soilMoisture === null ? 'No data' : z.soilMoisture + ' %' }}
                          </p>
                          <p class="small">{{ verdict(z) }}</p>
                          @if (z.worstSeverity) {
                            <app-badge [kind]="z.worstSeverity" />
                          }
                          <dl class="small num">
                            @if (z.airTemperature !== null) {
                              <div>
                                <dt>Air</dt>
                                <dd>{{ z.airTemperature }} °C</dd>
                              </div>
                            }
                            @if (z.airHumidity !== null) {
                              <div>
                                <dt>Humidity</dt>
                                <dd>{{ z.airHumidity }} %</dd>
                              </div>
                            }
                            @if (z.waterFlow !== null) {
                              <div>
                                <dt>Flow</dt>
                                <dd>{{ z.waterFlow }} L/min</dd>
                              </div>
                            }
                            @if (z.reservoirLevel !== null) {
                              <div>
                                <dt>Reservoir</dt>
                                <dd>{{ z.reservoirLevel }} %</dd>
                              </div>
                            }
                            @if (z.offlineDevices > 0) {
                              <div>
                                <dt>Silent sensors</dt>
                                <dd>{{ z.offlineDevices }}</dd>
                              </div>
                            }
                          </dl>
                        </div>
                      </li>
                    }
                  </ul>
                </div>
              } @empty {
                <p class="panel">
                  Add a farm, then a zone and its sensors, to see your fields here.
                  <a routerLink="/farms">Add a farm</a>
                </p>
              }
            </section>
            <aside>
              <section class="stack">
                <h2>To handle</h2>
                <ul class="todo">
                  @for (i of v.incidents.data; track i.id) {
                    <li>
                      <app-badge [kind]="i.severity" /><a [routerLink]="['/incidents', i.id]">{{ i.title }}</a
                      ><span class="muted small">{{ ago(i.openedAt) }}</span>
                    </li>
                  } @empty {
                    <li class="muted">No active incident.</li>
                  }
                </ul>
                @if (v.incidents.meta.total > v.incidents.data.length) {
                  <a routerLink="/incidents">See all {{ v.incidents.meta.total }} incidents</a>
                }
              </section>
              <section class="stack">
                <h2>Irrigation advice</h2>
                <ul class="todo">
                  @for (r of v.advice.data; track r.id) {
                    <li>
                      <app-badge [kind]="r.priority" /><a routerLink="/advice">{{ r.title }}</a
                      ><span class="muted small">{{ r.zone?.name }}</span>
                    </li>
                  } @empty {
                    <li class="muted">Nothing to change for now.</li>
                  }
                </ul>
              </section>
            </aside>
          </div>
        }
      </app-state>
    </div>
  `,
  styles: `
    .facts {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s1) var(--s5);
      margin-top: var(--s2);
      color: var(--muted);
    }
    .facts b {
      color: var(--text);
      font-weight: 700;
    }
    .columns {
      display: grid;
      gap: var(--s6);
      margin-top: var(--s4);
    }
    .farm + .farm {
      margin-top: var(--s6);
    }
    .farm h3 {
      padding-bottom: var(--s2);
      font-size: 1.0625rem;
      border-bottom: 2px solid var(--text);
    }
    .zones {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 17rem), 1fr));
    }
    .zones li {
      display: flex;
      gap: var(--s4);
      padding: var(--s4) var(--s4) var(--s5) 0;
    }
    .zone {
      flex: 1;
      min-width: 0;
    }
    .zone a {
      font-weight: 700;
      color: inherit;
    }
    .moisture {
      margin-top: var(--s2);
      font-size: 2rem;
      font-weight: 700;
      line-height: 1.1;
      letter-spacing: -0.03em;
    }
    .zone app-badge {
      margin-top: var(--s2);
    }
    dl {
      display: grid;
      margin-top: var(--s2);
    }
    dl div {
      display: flex;
      gap: var(--s3);
      justify-content: space-between;
      max-width: 13rem;
    }
    dt {
      color: var(--muted);
    }
    aside {
      display: grid;
      gap: var(--s6);
      align-content: start;
    }
    .todo {
      border-top: 1px solid var(--line-strong);
    }
    .todo li {
      display: grid;
      gap: var(--s1);
      justify-items: start;
      padding: var(--s3) 0;
      border-bottom: 1px solid var(--line);
    }
    .todo a {
      font-weight: 600;
    }
    @media (min-width: 80rem) {
      .columns {
        grid-template-columns: minmax(0, 1fr) 19rem;
      }
    }
  `,
})
export class OverviewPage {
  private readonly api = inject(Api);
  protected readonly view = new Loader(() =>
    forkJoin({
      overview: this.api.overview(),
      incidents: this.api.incidents({ active: true, pageSize: 5 }),
      advice: this.api.recommendations({ status: 'active', pageSize: 4 }),
    }),
  );
  protected readonly number = formatNumber;
  protected readonly ago = timeAgo;
  protected readonly title = computed(() => headline(this.view.data()!.overview));
  protected readonly farms = computed(() => {
    const farms = new Map<number, { id: number; name: string; zones: ZoneOverview[] }>();
    for (const z of this.view.data()?.overview.zones ?? []) {
      const farm = farms.get(z.farmId) ?? { id: z.farmId, name: z.farmName, zones: [] };
      farm.zones.push(z);
      farms.set(z.farmId, farm);
    }
    return [...farms.values()];
  });

  constructor() {
    const live = inject(Realtime);
    this.view.reload();
    // Readings arrive every second or so: they are grouped into one refresh every four seconds.
    live.readings$.pipe(takeUntilDestroyed()).subscribe(() => this.view.reloadSoon(4000));
    merge(live.incidents$, live.deviceStatus$, live.recommendations$, live.resumed$)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.view.reloadSoon(500));
    inject(DestroyRef).onDestroy(() => this.view.destroy());
  }

  protected verdict(z: ZoneOverview): string {
    switch (moistureState(z.soilMoisture, z.moistureMin, z.moistureMax)) {
      case 'dry':
        return `Too dry, ${z.moistureMin} to ${z.moistureMax} % is optimal`;
      case 'wet':
        return `Too wet, ${z.moistureMin} to ${z.moistureMax} % is optimal`;
      case 'optimal':
        return `Optimal, between ${z.moistureMin} and ${z.moistureMax} %`;
      case 'unknown':
        return z.soilMoisture === null ? 'No soil probe is reporting' : 'Choose a crop to judge this value';
    }
  }
}
