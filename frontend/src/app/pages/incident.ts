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
import { filter, Observable } from 'rxjs';
import { Api } from '../core/api';
import { AuthStore } from '../core/auth.store';
import { Feedback } from '../core/feedback';
import { messageOf } from '../core/http';
import { formatDate, METRICS } from '../core/labels';
import { Loader } from '../core/loader';
import type { IncidentDetail } from '../core/models';
import { Realtime } from '../core/realtime';
import { Badge } from '../shared/badge';
import { FormDialog, FormSpec } from '../shared/form-dialog';
import { RemoteState } from '../shared/ui';

const EVENTS: Record<string, string> = {
  opened: 'Opened',
  reminder: 'Reminder',
  escalated: 'Escalated',
  acknowledged: 'Acknowledged',
  assigned: 'Assigned',
  commented: 'Note',
  condition_cleared: 'Readings back to normal',
  resolved: 'Resolved',
};

@Component({
  imports: [RouterLink, Badge, FormDialog, RemoteState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <p><a routerLink="/incidents">Incidents</a></p>
      <app-state [loader]="incident">
        @if (incident.data(); as i) {
          <header class="stack">
            <div class="row"><app-badge [kind]="i.severity" /><app-badge [kind]="i.status" /></div>
            <h1>{{ i.title }}</h1>
            <p>{{ i.description }}.</p>
            @if (i.conditionClearedAt && i.status !== 'resolved') {
              <p class="notice">
                Readings are back to normal since {{ date(i.conditionClearedAt) }}. Check the zone, then
                resolve the incident.
              </p>
            }
            @if (i.status !== 'resolved') {
              <div class="row">
                @if (i.status === 'open') {
                  <button type="button" class="btn primary" [disabled]="busy()" (click)="acknowledge()">
                    Acknowledge
                  </button>
                }
                <button
                  type="button"
                  class="btn"
                  [class.primary]="i.status === 'acknowledged'"
                  (click)="resolve()"
                >
                  Resolve
                </button>
                @if (i.assigneeId !== auth.user()?.id && !auth.isAdmin()) {
                  <button type="button" class="btn" [disabled]="busy()" (click)="assign(auth.user()!.id)">
                    Assign to me
                  </button>
                }
                @if (auth.canManage()) {
                  <button type="button" class="btn" (click)="assignOther()">Assign to someone</button>
                }
                <button type="button" class="btn" (click)="comment()">Add note</button>
              </div>
            }
          </header>
          <div class="two">
            <section class="panel stack">
              <h2>History</h2>
              <ol class="timeline">
                @for (e of i.events; track e.id) {
                  <li [class]="e.type">
                    <p class="row">
                      <strong>{{ label(e.type) }}</strong>
                      <span class="muted small num">{{ date(e.createdAt) }}</span>
                    </p>
                    <p>{{ e.message }}</p>
                    <p class="muted small">{{ e.actorName ?? 'AgriSense' }}</p>
                  </li>
                }
              </ol>
            </section>
            <section class="panel">
              <h2>Details</h2>
              <dl>
                <div>
                  <dt>Zone</dt>
                  <dd>
                    <a [routerLink]="['/zones', i.zoneId]">{{ i.zone?.name }}</a>
                  </dd>
                </div>
                <div>
                  <dt>Device</dt>
                  <dd>{{ i.device?.name }}</dd>
                </div>
                <div>
                  <dt>Assigned to</dt>
                  <dd>{{ i.assigneeName ?? 'Nobody' }}</dd>
                </div>
                <div>
                  <dt>Value at opening</dt>
                  <dd class="num">{{ value(i.triggerValue) }}</dd>
                </div>
                <div>
                  <dt>Latest value</dt>
                  <dd class="num">{{ value(i.lastValue) }}</dd>
                </div>
                <div>
                  <dt>Abnormal readings</dt>
                  <dd class="num">{{ i.occurrenceCount }}</dd>
                </div>
                <div>
                  <dt>Ignored during cooldown</dt>
                  <dd class="num">{{ i.suppressedCount }}</dd>
                </div>
                <div>
                  <dt>Opened</dt>
                  <dd class="num">{{ date(i.openedAt) }}</dd>
                </div>
                @if (i.resolvedAt) {
                  <div>
                    <dt>Resolved</dt>
                    <dd class="num">{{ date(i.resolvedAt) }}</dd>
                  </div>
                }
              </dl>
            </section>
          </div>
        }
      </app-state>
    </div>
    @if (dialog(); as spec) {
      <app-form-dialog
        [spec]="spec"
        (closed)="dialog.set(null)"
        (saved)="dialog.set(null); incident.reload()"
      />
    }
  `,
  styles: `
    .two {
      display: grid;
      gap: var(--s5);
      align-items: start;
    }
    .timeline li {
      position: relative;
      padding: 0 0 var(--s5) var(--s5);
      border-left: 2px solid var(--line-strong);
    }
    .timeline li:last-child {
      padding-bottom: 0;
      border-color: transparent;
    }
    .timeline li::before {
      position: absolute;
      top: 0.3rem;
      left: -0.45rem;
      width: 0.8rem;
      height: 0.8rem;
      background: var(--surface);
      border: 3px solid var(--primary);
      border-radius: 50%;
      content: '';
    }
    .timeline li.opened::before,
    .timeline li.escalated::before {
      background: var(--critical);
      border-color: var(--critical);
      border-radius: 2px;
    }
    .timeline li.resolved::before {
      background: var(--primary);
    }
    dl {
      margin-top: var(--s2);
    }
    dl div {
      display: flex;
      gap: var(--s4);
      justify-content: space-between;
      padding: var(--s2) 0;
      border-bottom: 1px solid var(--line);
    }
    dl div:last-child {
      border: 0;
    }
    dt {
      color: var(--muted);
    }
    dd {
      text-align: right;
      font-weight: 600;
    }
    @media (min-width: 64rem) {
      .two {
        grid-template-columns: minmax(0, 1fr) 21rem;
      }
    }
  `,
})
export class IncidentPage {
  private readonly api = inject(Api);
  protected readonly auth = inject(AuthStore);
  private readonly feedback = inject(Feedback);
  readonly id = input.required({ transform: numberAttribute });
  protected readonly date = formatDate;
  protected readonly busy = signal(false);
  protected readonly dialog = signal<FormSpec | null>(null);
  protected readonly incident = new Loader(() => this.api.incident(this.id()));
  private readonly unit = computed(() => METRICS[this.incident.data()?.metric ?? 'soil_moisture'].unit);

  constructor() {
    const live = inject(Realtime);
    effect(() => {
      this.id();
      untracked(this.incident.reload);
    });
    live.incidents$
      .pipe(
        filter((e) => e.id === this.id()),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.incident.reloadSoon(200));
    live.readings$
      .pipe(
        filter((list) => list.some((r) => r.deviceId === this.incident.data()?.deviceId)),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.incident.reloadSoon(1500));
    inject(DestroyRef).onDestroy(() => this.incident.destroy());
  }

  protected label = (type: string) => EVENTS[type] ?? type;
  protected value = (v: number | null) => (v === null ? 'No reading' : `${v} ${this.unit()}`);

  protected acknowledge = () =>
    this.run(this.api.incidentAction(this.id(), 'acknowledge'), 'Incident acknowledged');
  protected assign = (assigneeId: number) =>
    this.run(this.api.incidentAction(this.id(), 'assign', { assigneeId }), 'Incident assigned to you');

  protected resolve(): void {
    this.dialog.set({
      heading: 'Resolve incident',
      action: 'Resolve',
      done: 'Incident resolved',
      fields: [
        {
          key: 'note',
          label: 'What was found and done',
          type: 'textarea',
          required: true,
          minLength: 3,
          hint: 'Kept in the history. Resolving is final; if the problem returns, a new incident opens.',
        },
      ],
      submit: (v) => this.api.incidentAction(this.id(), 'resolve', v),
    });
  }
  protected comment(): void {
    this.dialog.set({
      heading: 'Add note',
      action: 'Add note',
      done: 'Note added',
      fields: [{ key: 'message', label: 'Note', type: 'textarea', required: true, minLength: 2 }],
      submit: (v) => this.api.incidentAction(this.id(), 'comments', v),
    });
  }
  protected assignOther(): void {
    this.api.colleagues().subscribe({
      next: (people) =>
        this.dialog.set({
          heading: 'Assign incident',
          action: 'Assign',
          done: 'Incident assigned',
          fields: [
            {
              key: 'assigneeId',
              label: 'Person',
              type: 'select',
              required: true,
              options: people.map((p) => ({ value: p.id, label: p.fullName })),
              value: this.incident.data()?.assigneeId,
            },
          ],
          submit: (v) => this.api.incidentAction(this.id(), 'assign', v),
        }),
      error: (e) => this.feedback.error(messageOf(e)),
    });
  }

  private run(action: Observable<IncidentDetail>, done: string): void {
    this.busy.set(true);
    action.subscribe({
      next: (i) => {
        this.incident.data.set(i);
        this.busy.set(false);
        this.feedback.success(done);
      },
      error: (e) => {
        this.busy.set(false);
        this.feedback.error(messageOf(e));
        this.incident.reload(); // Someone else may have acted first.
      },
    });
  }
}
