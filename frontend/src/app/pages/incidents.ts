import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { merge } from 'rxjs';
import { Api, Query } from '../core/api';
import { Feedback } from '../core/feedback';
import { messageOf } from '../core/http';
import { formatDate, METRIC_OPTIONS } from '../core/labels';
import { Loader } from '../core/loader';
import { Realtime } from '../core/realtime';
import { Badge } from '../shared/badge';
import { Icon } from '../shared/icon';
import { Pager, RemoteState } from '../shared/ui';

@Component({
  imports: [RouterLink, Badge, Icon, Pager, RemoteState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Incidents</h1>
          <p>Repeated abnormal readings are grouped into one incident until someone resolves it.</p>
        </div>
        <button type="button" class="btn" (click)="download()"><app-icon name="download" />Export CSV</button>
      </header>
      <div class="filters">
        <div class="field">
          <label for="st">Status</label
          ><select id="st" (change)="status($any($event.target).value)">
            <option value="active">Active</option>
            <option value="">All</option>
            <option value="open">Open</option>
            <option value="acknowledged">Acknowledged</option>
            <option value="resolved">Resolved</option>
          </select>
        </div>
        <div class="field">
          <label for="sv">Severity</label
          ><select id="sv" (change)="filter({ severity: $any($event.target).value })">
            <option value="">All</option>
            <option value="critical">Critical</option>
            <option value="warning">Warning</option>
            <option value="info">Info</option>
          </select>
        </div>
        <div class="field">
          <label for="mt">Measurement</label
          ><select id="mt" (change)="filter({ metric: $any($event.target).value })">
            <option value="">All</option>
            @for (m of metrics; track m.value) {
              <option [value]="m.value">{{ m.label }}</option>
            }
          </select>
        </div>
      </div>
      <section class="panel stack">
        <app-state
          [loader]="incidents"
          [empty]="incidents.data()?.data?.length === 0"
          [emptyText]="
            activeOnly()
              ? 'No active incident. Choose All to see past ones.'
              : 'No incident matches these filters.'
          "
        >
          <table class="table">
            <caption class="sr-only">
              Incidents
            </caption>
            <thead>
              <tr>
                <th>Incident</th>
                <th>Severity</th>
                <th>Status</th>
                <th>Opened</th>
                <th class="right">Abnormal readings</th>
              </tr>
            </thead>
            <tbody>
              @for (i of incidents.data()?.data; track i.id) {
                <tr>
                  <td class="lead">
                    <a [routerLink]="['/incidents', i.id]"
                      ><strong>{{ i.title }}</strong></a
                    ><br /><span class="muted small">{{ i.zone?.farm?.name }}</span>
                  </td>
                  <td data-label="Severity"><app-badge [kind]="i.severity" /></td>
                  <td data-label="Status"><app-badge [kind]="i.status" /></td>
                  <td data-label="Opened" class="num">{{ date(i.openedAt) }}</td>
                  <td data-label="Abnormal readings" class="right num">{{ i.occurrenceCount }}</td>
                </tr>
              }
            </tbody>
          </table>
          <app-pager [page]="incidents.data()" (go)="filter({ page: $event })" />
        </app-state>
      </section>
    </div>
  `,
})
export class IncidentsPage {
  private readonly api = inject(Api);
  private readonly feedback = inject(Feedback);
  protected readonly metrics = METRIC_OPTIONS;
  protected readonly date = formatDate;
  protected readonly activeOnly = signal(true);
  private query: Query = { active: true, page: 1, pageSize: 15 };
  protected readonly incidents = new Loader(() => this.api.incidents(this.query));

  constructor() {
    this.incidents.reload();
    const live = inject(Realtime);
    merge(live.incidents$, live.resumed$)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.incidents.reloadSoon(300));
    inject(DestroyRef).onDestroy(() => this.incidents.destroy());
  }

  protected status(value: string): void {
    this.activeOnly.set(value === 'active');
    this.filter(value === 'active' ? { active: true, status: null } : { active: null, status: value });
  }
  protected filter(change: Query): void {
    this.query = { ...this.query, page: 1, ...change };
    this.incidents.reload();
  }
  protected download(): void {
    this.api.exportCsv('incidents', { ...this.query, page: null, pageSize: null }).subscribe({
      next: () => this.feedback.success('Incidents exported'),
      error: (e) => this.feedback.error(messageOf(e)),
    });
  }
}
