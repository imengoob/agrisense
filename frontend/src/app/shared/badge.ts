import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Icon, IconName } from './icon';

const KINDS: Record<string, { label: string; icon: IconName; tone: string }> = {
  online: { label: 'Online', icon: 'check', tone: 'good' },
  offline: { label: 'Offline', icon: 'offline', tone: 'bad' },
  unknown: { label: 'No contact yet', icon: 'unknown', tone: 'plain' },
  info: { label: 'Info', icon: 'info', tone: 'plain' },
  warning: { label: 'Warning', icon: 'incident', tone: 'warn' },
  critical: { label: 'Critical', icon: 'critical', tone: 'bad' },
  open: { label: 'Open', icon: 'incident', tone: 'warn' },
  acknowledged: { label: 'Acknowledged', icon: 'info', tone: 'sand' },
  resolved: { label: 'Resolved', icon: 'check', tone: 'good' },
  low: { label: 'Low priority', icon: 'info', tone: 'plain' },
  medium: { label: 'Medium priority', icon: 'incident', tone: 'warn' },
  high: { label: 'High priority', icon: 'critical', tone: 'bad' },
  active: { label: 'Active', icon: 'advice', tone: 'sand' },
  accepted: { label: 'Accepted', icon: 'check', tone: 'good' },
  dismissed: { label: 'Dismissed', icon: 'close', tone: 'plain' },
  expired: { label: 'No longer needed', icon: 'info', tone: 'plain' },
  archived: { label: 'Archived', icon: 'close', tone: 'plain' },
  enabled: { label: 'On', icon: 'check', tone: 'good' },
  disabled: { label: 'Off', icon: 'close', tone: 'plain' },
};

/** A status is always an icon shape plus a word; the colour only reinforces it. */
@Component({
  selector: 'app-badge',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': 'view().tone' },
  template: `<app-icon [name]="view().icon" />{{ view().label }}`,
  styles: `
    :host {
      display: inline-flex;
      gap: 0.3rem;
      align-items: center;
      padding: 0.1rem 0.5rem 0.1rem 0.35rem;
      font-size: 0.8125rem;
      font-weight: 650;
      white-space: nowrap;
      background: var(--bg);
      border-radius: var(--radius);
    }
    :host(.good) {
      color: var(--primary);
      background: var(--primary-tint);
    }
    :host(.warn) {
      color: #7c4a03;
      background: var(--warning-tint);
    }
    :host(.bad) {
      color: #a51616;
      background: var(--critical-tint);
    }
    :host(.sand) {
      color: #6b4420;
      background: var(--accent-tint);
    }
    app-icon {
      font-size: 0.875rem;
    }
  `,
})
export class Badge {
  readonly kind = input.required<string>();
  protected readonly view = computed(
    () => KINDS[this.kind()] ?? { label: this.kind(), icon: 'info' as const, tone: 'plain' },
  );
}
