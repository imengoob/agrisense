import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

const PATHS = {
  overview: 'M4 20V10m5.3 10V4m5.4 16v-8M20 20V7',
  live: 'M3 12h4l3-8 4 16 3-8h4',
  farm: 'M3 20h18M5 20V9l7-5 7 5v11M9.5 20v-6h5v6',
  device: 'M12 15v6M9 21h6M8 11a4 4 0 1 1 8 0 4 4 0 0 1-8 0M5 16a9 9 0 0 1 0-10M19 16a9 9 0 0 0 0-10',
  rule: 'M4 7h9m4 0h3M4 17h3m4 0h9M15 4.5v5M9 14.5v5',
  incident: 'M12 4 2.8 20h18.4zM12 10v4.5m0 2.7v.1',
  advice: 'M12 3s6.5 7 6.5 11.2A6.5 6.5 0 0 1 5.5 14.2C5.5 10 12 3 12 3zM9 15a3 3 0 0 0 3 2.8',
  analytics: 'M4 4v16h16M8 15l3.5-4 3 2.5L20 7',
  audit: 'M6 3h9l4 4v14H6zM9 11h7M9 15h7M9 7h3',
  users:
    'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.5a6.5 6.5 0 0 1 3.5 5.5',
  organization: 'M4 21V4h9v17M13 9h7v12M2 21h20M7 8h3M7 12h3M7 16h3M16 13h1.5M16 17h1.5',
  settings:
    'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM12 3v2.6M12 18.4V21M21 12h-2.6M5.6 12H3M18.4 5.6l-1.9 1.9M7.5 16.5l-1.9 1.9M18.4 18.4l-1.9-1.9M7.5 7.5 5.6 5.6',
  more: 'M5 12h.1M12 12h.1M19 12h.1',
  close: 'M6 6l12 12M18 6 6 18',
  check: 'M4.5 12.5 10 18 19.5 7',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.8v.1',
  critical: 'M8 3h8l5 5v8l-5 5H8l-5-5V8zM12 8v5m0 3v.1',
  offline:
    'M4 4l16 16M8.5 8.6A4 4 0 0 0 12 15M15.8 12.2A4 4 0 0 0 11 7.1M5 16a9 9 0 0 1-.6-9M19 16a9 9 0 0 0 0-10',
  unknown:
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.1.9-1.1 1.8M12 16.5v.1',
  plus: 'M12 5v14M5 12h14',
  download: 'M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 20h14',
  logout: 'M14 4H5v16h9M10 12h11m-3.5-3.5L21 12l-3.5 3.5',
} as const;
export type IconName = keyof typeof PATHS;

@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path [attr.d]="path()" /></svg>`,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      width: 1.25em;
      height: 1.25em;
    }
    svg {
      width: 100%;
      height: 100%;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.9;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  protected readonly path = computed(() => PATHS[this.name()]);
}
