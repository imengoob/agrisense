import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { Api, Query } from '../core/api';
import { formatDate } from '../core/labels';
import { Loader } from '../core/loader';
import type { AuditLog } from '../core/models';
import { Pager, RemoteState } from '../shared/ui';

const RESOURCES = [
  'user',
  'farm',
  'zone',
  'crop',
  'device',
  'rule',
  'incident',
  'recommendation',
  'ingestion_key',
  'organization',
  'readings',
  'endpoint',
];

@Component({
  imports: [Pager, RemoteState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Audit trail</h1>
          <p>Who did what, and when. Entries cannot be changed or deleted.</p>
        </div>
      </header>
      <div class="filters">
        <div class="field">
          <label for="r">Resource</label
          ><select id="r" (change)="filter({ resourceType: $any($event.target).value })">
            <option value="">All</option>
            @for (r of resources; track r) {
              <option [value]="r">{{ words(r) }}</option>
            }
          </select>
        </div>
        <div class="field">
          <label for="f">From</label
          ><input id="f" type="date" (change)="filter({ from: $any($event.target).value })" />
        </div>
        <div class="field">
          <label for="t">To</label
          ><input
            id="t"
            type="date"
            (change)="
              filter({ to: $any($event.target).value && $any($event.target).value + 'T23:59:59.999Z' })
            "
          />
        </div>
      </div>
      <section class="panel stack">
        <app-state
          [loader]="logs"
          [empty]="logs.data()?.data?.length === 0"
          emptyText="No entry matches these filters."
        >
          <table class="table">
            <caption class="sr-only">
              Audit entries
            </caption>
            <thead>
              <tr>
                <th>Action</th>
                <th>By</th>
                <th>Resource</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              @for (l of logs.data()?.data; track l.id) {
                <tr>
                  <td class="lead">
                    <strong>{{ words(l.action) }}</strong>
                    @if (details(l); as d) {
                      <details>
                        <summary class="small">Submitted values</summary>
                        <pre>{{ d }}</pre>
                      </details>
                    }
                  </td>
                  <td data-label="By">{{ l.actorLabel }}</td>
                  <td data-label="Resource">{{ words(l.resourceType) }} {{ l.resourceId }}</td>
                  <td data-label="When" class="num">{{ date(l.createdAt) }}</td>
                </tr>
              }
            </tbody>
          </table>
          <app-pager [page]="logs.data()" (go)="filter({ page: $event })" />
        </app-state>
      </section>
    </div>
  `,
  styles: `
    summary {
      color: var(--primary);
      cursor: pointer;
    }
    pre {
      margin: var(--s2) 0 0;
      font: inherit;
      font-size: 0.8125rem;
      white-space: pre-wrap;
    }
  `,
})
export class AuditPage {
  private readonly api = inject(Api);
  private query: Query = { page: 1, pageSize: 20 };
  protected readonly resources = RESOURCES;
  protected readonly date = formatDate;
  protected readonly logs = new Loader(() => this.api.auditLogs(this.query));

  constructor() {
    this.logs.reload();
    inject(DestroyRef).onDestroy(() => this.logs.destroy());
  }

  protected filter(change: Query): void {
    this.query = { ...this.query, page: 1, ...change };
    this.logs.reload();
  }
  /** "ingestion_key.created" reads as "Ingestion key created". */
  protected words(code: string): string {
    const text = code.replace(/[._]/g, ' ');
    return text[0].toUpperCase() + text.slice(1);
  }
  protected details(l: AuditLog): string | null {
    const entries = Object.entries(l.details ?? {});
    return entries.length
      ? entries.map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('\n')
      : null;
  }
}
