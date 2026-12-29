import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { forkJoin, map } from 'rxjs';
import { Api } from '../core/api';
import { AuthStore } from '../core/auth.store';
import { Feedback } from '../core/feedback';
import { messageOf } from '../core/http';
import { CONDITIONS, describeRule, duration, METRIC_OPTIONS } from '../core/labels';
import { Loader } from '../core/loader';
import type { Rule } from '../core/models';
import { Badge } from '../shared/badge';
import { FormDialog, FormSpec } from '../shared/form-dialog';
import { Icon } from '../shared/icon';
import { RemoteState, ScopeNotice } from '../shared/ui';

const SEVERITIES = [
  { value: 'info', label: 'Info' },
  { value: 'warning', label: 'Warning' },
  { value: 'critical', label: 'Critical' },
];

@Component({
  imports: [Badge, FormDialog, Icon, RemoteState, ScopeNotice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Rules</h1>
          <p>A rule opens an incident when a reading crosses its limit. Changes apply to the next reading.</p>
        </div>
        @if (auth.canCreate()) {
          <button type="button" class="btn primary" (click)="edit()"><app-icon name="plus" />Add rule</button>
        }
      </header>
      <app-scope-notice />
      <app-state
        [loader]="view"
        [empty]="view.data()?.rules?.length === 0"
        emptyText="No rule yet, so no incident can be raised. Add one for soil moisture first."
      >
        <ul class="rules">
          @for (r of view.data()?.rules; track r.id) {
            <li [class.off]="!r.isEnabled">
              <div>
                <h2>{{ r.name }}</h2>
                <p>{{ describe(r) }}</p>
                <p class="muted small">
                  {{ scope(r) }}. Cooldown {{ time(r.cooldownSec) }}.
                  {{
                    r.escalateAfterSec ? 'Escalates after ' + time(r.escalateAfterSec) : 'Never escalates'
                  }}.
                  {{ r.autoResolve ? 'Resolves by itself.' : 'Someone has to resolve it.' }}
                </p>
              </div>
              <div class="row">
                <app-badge [kind]="r.severity" /><app-badge [kind]="r.isEnabled ? 'enabled' : 'disabled'" />
              </div>
              @if (auth.canManage()) {
                <div class="row">
                  <button
                    type="button"
                    class="btn quiet"
                    (click)="toggle(r)"
                    [attr.aria-label]="(r.isEnabled ? 'Turn off ' : 'Turn on ') + r.name"
                  >
                    {{ r.isEnabled ? 'Turn off' : 'Turn on' }}
                  </button>
                  <button
                    type="button"
                    class="btn quiet"
                    (click)="edit(r)"
                    [attr.aria-label]="'Edit ' + r.name"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    class="btn quiet"
                    (click)="archive(r)"
                    [attr.aria-label]="'Archive ' + r.name"
                  >
                    Archive
                  </button>
                </div>
              }
            </li>
          }
        </ul>
      </app-state>
    </div>
    @if (dialog(); as spec) {
      <app-form-dialog [spec]="spec" (closed)="dialog.set(null)" (saved)="dialog.set(null); view.reload()" />
    }
  `,
  styles: `
    .rules {
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: var(--radius-l);
    }
    li {
      display: grid;
      gap: var(--s3);
      padding: var(--s4) var(--s5);
      border-bottom: 1px solid var(--line);
    }
    li:last-child {
      border: 0;
    }
    .off h2,
    .off p {
      color: var(--muted);
    }
    @media (min-width: 64rem) {
      li {
        grid-template-columns: minmax(0, 1fr) auto 15rem;
        align-items: center;
      }
      li > :last-child {
        justify-content: end;
      }
    }
  `,
})
export class RulesPage {
  private readonly api = inject(Api);
  protected readonly auth = inject(AuthStore);
  private readonly feedback = inject(Feedback);
  protected readonly describe = describeRule;
  protected readonly time = duration;
  protected readonly dialog = signal<FormSpec | null>(null);
  protected readonly view = new Loader(() =>
    forkJoin({
      rules: this.api.rules.list(),
      farms: this.api.farms.list(),
      zones: this.api.zones.list(),
    }).pipe(map((v) => ({ rules: v.rules.data, farms: v.farms.data, zones: v.zones.data }))),
  );

  constructor() {
    this.view.reload();
    inject(DestroyRef).onDestroy(() => this.view.destroy());
  }

  protected scope(r: Rule): string {
    const v = this.view.data()!;
    if (r.zoneId) return `Zone ${v.zones.find((z) => z.id === r.zoneId)?.name ?? r.zoneId}`;
    if (r.farmId) return `Farm ${v.farms.find((f) => f.id === r.farmId)?.name ?? r.farmId}`;
    return 'All zones';
  }

  protected edit(r?: Rule): void {
    const v = this.view.data()!;
    const own = <T extends { organizationId: number }>(rows: T[]) =>
      rows.filter((x) => !r || x.organizationId === r.organizationId);
    const is =
      (...conditions: string[]) =>
      (value: Record<string, unknown>) =>
        conditions.includes(String(value['condition']));
    this.dialog.set({
      heading: r ? 'Edit rule' : 'Add rule',
      action: r ? 'Save changes' : 'Add rule',
      done: r ? 'Rule saved' : 'Rule added',
      fields: [
        { key: 'name', label: 'Name', required: true, minLength: 2, value: r?.name },
        {
          key: 'condition',
          label: 'Trigger',
          type: 'select',
          required: true,
          options: Object.entries(CONDITIONS).map(([value, label]) => ({ value, label })),
          value: r?.condition ?? 'below',
        },
        {
          key: 'metric',
          label: 'Measurement',
          type: 'select',
          required: true,
          options: METRIC_OPTIONS,
          value: r?.metric,
          showIf: is('below', 'above', 'outside_range'),
        },
        {
          key: 'thresholdMin',
          label: 'Minimum',
          type: 'number',
          required: true,
          value: r?.thresholdMin,
          showIf: is('below', 'outside_range'),
          hint: 'In the unit of the measurement',
        },
        {
          key: 'thresholdMax',
          label: 'Maximum',
          type: 'number',
          required: true,
          value: r?.thresholdMax,
          showIf: is('above', 'outside_range'),
          hint: 'In the unit of the measurement',
        },
        {
          key: 'noDataAfterSec',
          label: 'Seconds of silence',
          type: 'number',
          required: true,
          min: 5,
          value: r?.noDataAfterSec ?? 60,
          showIf: is('no_data'),
        },
        {
          key: 'zoneId',
          label: 'Zone',
          type: 'select',
          options: own(v.zones).map((z) => ({ value: z.id, label: `${z.name}, ${z.farm?.name}` })),
          value: r?.zoneId,
          emptyLabel: 'All zones',
        },
        {
          key: 'farmId',
          label: 'Farm',
          type: 'select',
          options: own(v.farms).map((f) => ({ value: f.id, label: f.name })),
          value: r?.farmId,
          emptyLabel: 'All farms',
          showIf: (value) => !value['zoneId'],
        },
        {
          key: 'severity',
          label: 'Severity',
          type: 'select',
          required: true,
          options: SEVERITIES,
          value: r?.severity ?? 'warning',
        },
        {
          key: 'cooldownSec',
          label: 'Cooldown in seconds',
          type: 'number',
          required: true,
          min: 0,
          max: 604800,
          value: r?.cooldownSec ?? 300,
          hint: 'Shortest time between two notifications, and before a resolved incident can reopen',
        },
        {
          key: 'escalateAfterSec',
          label: 'Escalate after seconds',
          type: 'number',
          min: 5,
          max: 604800,
          value: r ? r.escalateAfterSec : 900,
          hint: 'Raises the severity if the problem lasts. Leave empty to never escalate.',
        },
        {
          key: 'autoResolve',
          label: 'Resolve by itself when readings are normal again',
          type: 'checkbox',
          value: r?.autoResolve ?? false,
        },
      ],
      submit: (value) => (r ? this.api.rules.update(r.id, value) : this.api.rules.create(value)),
    });
  }

  protected toggle(r: Rule): void {
    this.api.rules.update(r.id, { isEnabled: !r.isEnabled }).subscribe({
      next: () => {
        this.feedback.success(`${r.name} turned ${r.isEnabled ? 'off' : 'on'}`);
        this.view.reload();
      },
      error: (e) => this.feedback.error(messageOf(e)),
    });
  }

  protected async archive(r: Rule): Promise<void> {
    if (
      !(await this.feedback.confirm(
        `Archive ${r.name}?`,
        'It stops detecting anything. Incidents it already raised are kept.',
        'Archive rule',
      ))
    )
      return;
    this.api.rules.archive(r.id).subscribe({
      next: () => {
        this.feedback.success(`${r.name} archived`);
        this.view.reload();
      },
      error: (e) => this.feedback.error(messageOf(e)),
    });
  }
}
