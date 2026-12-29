import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Api } from '../core/api';
import { METRIC_OPTIONS, METRICS, timeAgo } from '../core/labels';
import { Loader } from '../core/loader';
import type { Device } from '../core/models';
import { Realtime } from '../core/realtime';
import { Badge } from '../shared/badge';
import { RemoteState } from '../shared/ui';

/** Every sensor with its latest value, updated from the event stream without any polling. */
@Component({
  imports: [Badge, RemoteState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Live readings</h1>
          <p>Values change on their own as sensors report. A sensor that stays silent turns offline.</p>
        </div>
      </header>
      <div class="filters">
        <div class="field">
          <label for="metric">Measurement</label>
          <select id="metric" (change)="metric.set($any($event.target).value)">
            <option value="">All</option>
            @for (m of metrics; track m.value) {
              <option [value]="m.value">{{ m.label }}</option>
            }
          </select>
        </div>
        <div class="field">
          <label for="status">Status</label>
          <select id="status" (change)="status.set($any($event.target).value)">
            <option value="">All</option>
            <option value="online">Online</option>
            <option value="offline">Offline</option>
            <option value="unknown">No contact yet</option>
          </select>
        </div>
      </div>
      <app-state
        [loader]="devices"
        [empty]="groups().length === 0"
        emptyText="No sensor matches these filters."
      >
        @for (g of groups(); track g.zoneId) {
          <section>
            <h2>{{ g.name }}</h2>
            <ul class="board">
              @for (d of g.devices; track d.id) {
                <li [class.silent]="d.status !== 'online'">
                  <span class="name">{{ d.name }}</span>
                  @for (tick of [d.lastReadingAt]; track tick) {
                    <span class="value num" [attr.data-serial]="d.serial"
                      >{{ d.lastReadingValue ?? '–' }} <small>{{ unit(d) }}</small></span
                    >
                  }
                  <app-badge [kind]="d.status" />
                  <span class="muted small">{{ ago(d.lastReadingAt) }}</span>
                </li>
              }
            </ul>
          </section>
        }
      </app-state>
    </div>
  `,
  styles: `
    .filters {
      max-width: 26rem;
    }
    h2 {
      padding-bottom: var(--s2);
      border-bottom: 2px solid var(--text);
    }
    .board {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 15.5rem), 1fr));
      gap: 0 var(--s5);
    }
    li {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: var(--s1) var(--s3);
      align-items: center;
      padding: var(--s3) 0;
      border-bottom: 1px solid var(--line);
    }
    .name {
      min-width: 0;
      overflow-wrap: anywhere;
      font-weight: 600;
    }
    .value {
      justify-self: end;
      padding: 0 var(--s1);
      font-size: 1.375rem;
      font-weight: 700;
      letter-spacing: -0.02em;
      border-radius: var(--radius);
      animation: flash 1.2s ease-out;
    }
    .value small {
      font-size: 0.8125rem;
      font-weight: 550;
      letter-spacing: 0;
    }
    .silent .value {
      color: var(--muted);
    }
    li > :last-child {
      justify-self: end;
    }
    app-badge {
      justify-self: start;
    }
    @keyframes flash {
      from {
        background: rgb(34 197 94 / 0.35);
      }
    }
  `,
})
export class LivePage {
  private readonly api = inject(Api);
  protected readonly metrics = METRIC_OPTIONS;
  protected readonly metric = signal('');
  protected readonly status = signal('');
  protected readonly devices = new Loader(() => this.api.devices.list());
  private readonly now = signal(Date.now());

  protected readonly groups = computed(() => {
    const groups = new Map<number, { zoneId: number; name: string; devices: Device[] }>();
    for (const d of this.devices.data()?.data ?? []) {
      if ((this.metric() && d.metric !== this.metric()) || (this.status() && d.status !== this.status()))
        continue;
      const g = groups.get(d.zoneId) ?? {
        zoneId: d.zoneId,
        name: `${d.zone?.name}, ${d.zone?.farm?.name}`,
        devices: [],
      };
      g.devices.push(d);
      groups.set(d.zoneId, g);
    }
    return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  });

  constructor() {
    const live = inject(Realtime);
    this.devices.reload();
    live.readings$.pipe(takeUntilDestroyed()).subscribe((events) => {
      const latest = new Map(events.map((e) => [e.deviceId, e]));
      this.patch((d) => {
        const e = latest.get(d.id);
        return e
          ? { lastReadingValue: e.value, lastReadingAt: e.recordedAt, lastSeenAt: e.recordedAt }
          : null;
      });
    });
    live.deviceStatus$
      .pipe(takeUntilDestroyed())
      .subscribe((e) => this.patch((d) => (d.id === e.deviceId ? { status: e.status } : null)));
    live.resumed$.pipe(takeUntilDestroyed()).subscribe(this.devices.reload);
    const timer = setInterval(() => this.now.set(Date.now()), 5000);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      this.devices.destroy();
    });
  }

  protected unit = (d: Device) => METRICS[d.metric].unit;
  protected ago = (iso: string | null) => timeAgo(iso, this.now());

  private patch(change: (d: Device) => Partial<Device> | null): void {
    this.devices.data.update(
      (page) => page && { ...page, data: page.data.map((d) => ({ ...d, ...(change(d) ?? {}) })) },
    );
  }
}
