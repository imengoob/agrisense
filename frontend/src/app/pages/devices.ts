import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Api, Query } from '../core/api';
import { AuthStore } from '../core/auth.store';
import { Feedback } from '../core/feedback';
import { messageOf } from '../core/http';
import { formatDate, METRIC_OPTIONS, METRICS, SIMULATION_MODES, timeAgo } from '../core/labels';
import { Loader } from '../core/loader';
import type { Device, SimulationMode } from '../core/models';
import { Realtime } from '../core/realtime';
import { Badge } from '../shared/badge';
import { FormDialog, FormSpec } from '../shared/form-dialog';
import { Icon } from '../shared/icon';
import { Pager, RemoteState, ScopeNotice } from '../shared/ui';

const MODES = Object.entries(SIMULATION_MODES).map(([value, label]) => ({
  value: value as SimulationMode,
  label,
}));

@Component({
  imports: [Badge, FormDialog, Icon, Pager, RemoteState, ScopeNotice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Devices</h1>
          <p>
            Virtual sensors. Change what a sensor simulates to test your rules: the effect shows within
            seconds.
          </p>
        </div>
        @if (auth.canCreate()) {
          <button type="button" class="btn primary" (click)="edit()">
            <app-icon name="plus" />Register device
          </button>
        }
      </header>
      <app-scope-notice />
      <div class="filters">
        <div class="field">
          <label for="q">Name</label
          ><input id="q" type="search" (input)="filter('search', $any($event.target).value)" />
        </div>
        <div class="field">
          <label for="m">Measurement</label
          ><select id="m" (change)="filter('metric', $any($event.target).value)">
            <option value="">All</option>
            @for (m of metrics; track m.value) {
              <option [value]="m.value">{{ m.label }}</option>
            }
          </select>
        </div>
        <div class="field">
          <label for="s">Status</label
          ><select id="s" (change)="filter('status', $any($event.target).value)">
            <option value="">All</option>
            <option value="online">Online</option>
            <option value="offline">Offline</option>
            <option value="unknown">No contact yet</option>
          </select>
        </div>
        <div class="field">
          <label for="z">Zone</label
          ><select id="z" (change)="filter('zoneId', $any($event.target).value)">
            <option value="">All</option>
            @for (z of zones.data()?.data; track z.id) {
              <option [value]="z.id">{{ z.name }}</option>
            }
          </select>
        </div>
      </div>
      <section class="panel stack">
        <app-state
          [loader]="devices"
          [empty]="devices.data()?.data?.length === 0"
          emptyText="No device matches these filters."
        >
          <table class="table">
            <caption class="sr-only">
              Devices
            </caption>
            <thead>
              <tr>
                <th>Device</th>
                <th class="roomy">Zone</th>
                <th>Status</th>
                <th class="right">Latest reading</th>
                <th>Simulates</th>
                <th><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (d of devices.data()?.data; track d.id) {
                <tr>
                  <td class="lead">
                    <strong>{{ d.name }}</strong><br /><span class="muted small"
                      >{{ d.serial }}, every {{ d.reportingIntervalSec }} s</span
                    >
                  </td>
                  <td data-label="Zone" class="roomy">{{ d.zone?.name }}</td>
                  <td data-label="Status"><app-badge [kind]="d.isEnabled ? d.status : 'disabled'" /></td>
                  <td data-label="Latest reading" class="right num" [title]="date(d.lastReadingAt)">
                    {{ d.lastReadingValue ?? '–' }} {{ unit(d) }}<br class="wide" />
                    <span class="muted small">{{ ago(d.lastReadingAt) }}</span>
                  </td>
                  <td data-label="Simulates">
                    @if (auth.canManage()) {
                      <select
                        [attr.aria-label]="'What ' + d.name + ' simulates'"
                        (change)="simulate(d, $any($event.target).value)"
                      >
                        @for (o of modes; track o.value) {
                          <option [value]="o.value" [selected]="o.value === d.simulationMode">
                            {{ o.label }}
                          </option>
                        }
                      </select>
                    } @else {
                      {{ modeLabel(d) }}
                    }
                  </td>
                  <td class="actions">
                    @if (auth.canManage()) {
                      <button
                        type="button"
                        class="btn quiet"
                        (click)="edit(d)"
                        [attr.aria-label]="'Edit ' + d.name"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        class="btn quiet"
                        (click)="archive(d)"
                        [attr.aria-label]="'Archive ' + d.name"
                      >
                        Archive
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
          <app-pager [page]="devices.data()" (go)="go($event)" />
        </app-state>
      </section>
    </div>
    @if (dialog(); as spec) {
      <app-form-dialog
        [spec]="spec"
        (closed)="dialog.set(null)"
        (saved)="dialog.set(null); devices.reload()"
      />
    }
  `,
  styles: `
    td select {
      width: auto;
      max-width: 11rem;
    }
    /* The device name already mentions the zone; the column goes first when space is short. */
    @media (min-width: 48rem) and (max-width: 79.99rem) {
      .roomy {
        display: none;
      }
    }
    @media (max-width: 47.99rem) {
      .wide {
        display: none;
      }
    }
  `,
})
export class DevicesPage {
  private readonly api = inject(Api);
  protected readonly auth = inject(AuthStore);
  private readonly feedback = inject(Feedback);
  protected readonly metrics = METRIC_OPTIONS;
  protected readonly modes = MODES;
  protected readonly date = formatDate;
  protected readonly ago = timeAgo;
  protected readonly dialog = signal<FormSpec | null>(null);
  private query: Query = { page: 1, pageSize: 15 };
  protected readonly devices = new Loader(() => this.api.devices.list(this.query));
  protected readonly zones = new Loader(() => this.api.zones.list());

  constructor() {
    this.devices.reload();
    this.zones.reload();
    const live = inject(Realtime);
    live.readings$.pipe(takeUntilDestroyed()).subscribe(() => this.devices.reloadSoon(5000));
    live.deviceStatus$.pipe(takeUntilDestroyed()).subscribe(() => this.devices.reloadSoon(300));
    inject(DestroyRef).onDestroy(() => [this.devices, this.zones].forEach((l) => l.destroy()));
  }

  protected unit = (d: Device) => METRICS[d.metric].unit;
  protected modeLabel = (d: Device) => SIMULATION_MODES[d.simulationMode];

  protected filter(key: string, value: string): void {
    this.query = { ...this.query, [key]: value, page: 1 };
    this.devices.reloadSoon(250);
  }
  protected go(page: number): void {
    this.query = { ...this.query, page };
    this.devices.reload();
  }

  protected edit(d?: Device): void {
    const zones = (this.zones.data()?.data ?? []).filter((z) => !d || z.organizationId === d.organizationId);
    this.dialog.set({
      heading: d ? 'Edit device' : 'Register device',
      action: d ? 'Save changes' : 'Register device',
      done: d ? 'Device saved' : 'Device registered',
      fields: [
        { key: 'name', label: 'Name', required: true, minLength: 2, value: d?.name },
        ...(d
          ? []
          : [
              {
                key: 'serial',
                label: 'Serial number',
                required: true,
                minLength: 3,
                hint: 'Letters, digits and dashes. Cannot be changed later.',
              },
              {
                key: 'metric',
                label: 'Measurement',
                type: 'select' as const,
                required: true,
                options: METRIC_OPTIONS,
                hint: 'Cannot be changed later.',
              },
            ]),
        {
          key: 'zoneId',
          label: 'Zone',
          type: 'select',
          required: true,
          options: zones.map((z) => ({ value: z.id, label: `${z.name}, ${z.farm?.name}` })),
          value: d?.zoneId,
        },
        {
          key: 'reportingIntervalSec',
          label: 'Seconds between readings',
          type: 'number',
          required: true,
          min: 1,
          max: 86400,
          value: d?.reportingIntervalSec ?? 10,
        },
        {
          key: 'offlineAfterSec',
          label: 'Offline after seconds of silence',
          type: 'number',
          required: true,
          min: 5,
          max: 604800,
          value: d?.offlineAfterSec ?? 45,
          hint: 'Must be longer than the time between readings',
        },
        {
          key: 'isEnabled',
          label: 'Accept readings from this device',
          type: 'checkbox',
          value: d?.isEnabled ?? true,
        },
      ],
      submit: (v) => (d ? this.api.devices.update(d.id, v) : this.api.devices.create(v)),
    });
  }

  protected simulate(d: Device, simulationMode: SimulationMode): void {
    this.api.devices.update(d.id, { simulationMode }).subscribe({
      next: () =>
        this.feedback.success(`${d.name} now simulates: ${SIMULATION_MODES[simulationMode].toLowerCase()}`),
      error: (e) => {
        this.feedback.error(messageOf(e));
        this.devices.reload();
      },
    });
  }

  protected async archive(d: Device): Promise<void> {
    if (
      !(await this.feedback.confirm(
        `Archive ${d.name}?`,
        'Its readings are no longer accepted and it stops raising incidents. Past readings are kept.',
        'Archive device',
      ))
    )
      return;
    this.api.devices.archive(d.id).subscribe({
      next: () => {
        this.feedback.success(`${d.name} archived`);
        this.devices.reload();
      },
      error: (e) => this.feedback.error(messageOf(e)),
    });
  }
}
