import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { merge } from 'rxjs';
import { Api } from '../core/api';
import { AuthStore } from '../core/auth.store';
import { Feedback } from '../core/feedback';
import { messageOf } from '../core/http';
import { formatDate, formatNumber } from '../core/labels';
import { Loader } from '../core/loader';
import type { Recommendation } from '../core/models';
import { Realtime } from '../core/realtime';
import { Badge } from '../shared/badge';
import { RemoteState } from '../shared/ui';

const SOURCES = { measurement: 'measured', rule: 'your rule', profile: 'zone profile' };

@Component({
  imports: [RouterLink, Badge, RemoteState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Irrigation advice</h1>
          <p>
            Derived from current measurements, your rules and each crop. You decide: AgriSense never opens or
            closes a valve.
          </p>
        </div>
        @if (!auth.isAdmin() || auth.organization()) {
          <button type="button" class="btn" [disabled]="busy()" (click)="recompute()">Check again now</button>
        }
      </header>
      <div class="field status">
        <label for="s">Show</label>
        <select id="s" (change)="status.set($any($event.target).value); advice.reload()">
          <option value="active">Current advice</option>
          <option value="accepted">Accepted</option>
          <option value="dismissed">Dismissed</option>
          <option value="expired">No longer needed</option>
        </select>
      </div>
      <app-state
        [loader]="advice"
        [empty]="advice.data()?.data?.length === 0"
        [emptyText]="
          status() === 'active'
            ? 'Nothing to change: every zone with a crop and working soil probes is within its limits.'
            : 'None yet.'
        "
      >
        <ul class="list">
          @for (r of advice.data()?.data; track r.id) {
            <li class="panel">
              <div class="stack">
                <div class="row">
                  <app-badge [kind]="r.status === 'active' ? r.priority : r.status" /><a
                    [routerLink]="['/zones', r.zoneId]"
                    >{{ r.zone?.name }}, {{ r.zone?.farm?.name }}</a
                  >
                </div>
                <h2>{{ r.title }}</h2>
                <p><strong>Why.</strong> {{ r.reason }}</p>
                <p><strong>What to do.</strong> {{ r.suggestedAction }}</p>
                @if (r.suggestedVolumeL) {
                  <p class="muted small">
                    {{ number(r.suggestedVolumeL) }} L is an estimate: moisture gap × root depth × area ÷
                    irrigation efficiency.
                  </p>
                }
                @if (r.status === 'active') {
                  <div class="row">
                    <button type="button" class="btn primary" (click)="decide(r, 'accepted')">Accept</button
                    ><button type="button" class="btn" (click)="decide(r, 'dismissed')">Dismiss</button>
                  </div>
                }
              </div>
              <div>
                <h3>Based on</h3>
                <dl>
                  @for (e of r.evidence; track e.label) {
                    <div>
                      <dt>
                        {{ e.label }}<br /><span class="muted small">{{ source(e.source) }}</span>
                      </dt>
                      <dd class="num">{{ e.value }} {{ e.unit }}</dd>
                    </div>
                  }
                </dl>
                <p class="muted small">Updated {{ date(r.updatedAt) }}</p>
              </div>
            </li>
          }
        </ul>
      </app-state>
    </div>
  `,
  styles: `
    .status {
      max-width: 14rem;
    }
    .list {
      display: grid;
      gap: var(--s4);
    }
    li {
      display: grid;
      gap: var(--s5);
    }
    p {
      max-width: 68ch;
    }
    dl {
      margin: var(--s2) 0;
    }
    dl div {
      display: flex;
      gap: var(--s4);
      justify-content: space-between;
      padding: var(--s2) 0;
      line-height: 1.3;
      border-bottom: 1px solid var(--line);
    }
    dd {
      font-weight: 700;
      text-align: right;
    }
    @media (min-width: 64rem) {
      li {
        grid-template-columns: minmax(0, 1fr) 19rem;
      }
    }
  `,
})
export class AdvicePage {
  private readonly api = inject(Api);
  protected readonly auth = inject(AuthStore);
  private readonly feedback = inject(Feedback);
  protected readonly status = signal('active');
  protected readonly busy = signal(false);
  protected readonly date = formatDate;
  protected readonly number = formatNumber;
  protected readonly source = (s: keyof typeof SOURCES) => SOURCES[s];
  protected readonly advice = new Loader(() =>
    this.api.recommendations({ status: this.status(), pageSize: 50 }),
  );

  constructor() {
    this.advice.reload();
    const live = inject(Realtime);
    merge(live.recommendations$, live.resumed$)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.advice.reloadSoon(500));
    inject(DestroyRef).onDestroy(() => this.advice.destroy());
  }

  protected recompute(): void {
    this.busy.set(true);
    this.api.refreshRecommendations().subscribe({
      next: () => {
        this.busy.set(false);
        this.feedback.success('Advice is up to date');
        this.advice.reload();
      },
      error: (e) => {
        this.busy.set(false);
        this.feedback.error(messageOf(e));
      },
    });
  }

  protected decide(r: Recommendation, decision: 'accepted' | 'dismissed'): void {
    this.api.decide(r.id, decision).subscribe({
      next: () => {
        this.feedback.success(`Advice ${decision}. It will not come back for this zone within the hour.`);
        this.advice.reload();
      },
      error: (e) => {
        this.feedback.error(messageOf(e));
        this.advice.reload();
      },
    });
  }
}
