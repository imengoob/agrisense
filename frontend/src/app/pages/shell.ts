import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Api } from '../core/api';
import { AuthStore } from '../core/auth.store';
import { Feedback } from '../core/feedback';
import { ROLES } from '../core/labels';
import { Loader } from '../core/loader';
import { Realtime } from '../core/realtime';
import { Icon, IconName } from '../shared/icon';

interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  show?: () => boolean;
}

@Component({
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="skip" href="#content" (click)="skip($event)">Skip to content</a>
    <div class="layout">
      <nav class="rail on-dark" [class.open]="menuOpen()" aria-label="Main">
        <p class="brand">AgriSense</p>
        @if (auth.isAdmin()) {
          <div class="org">
            <label for="org">Organization</label>
            <select id="org" (change)="chooseOrganization($event)">
              <option value="">All organizations</option>
              @for (o of organizations.data()?.data; track o.id) {
                <option [value]="o.id" [selected]="auth.organization()?.id === o.id">{{ o.name }}</option>
              }
            </select>
          </div>
        } @else {
          <p class="org-name">{{ auth.user()?.organizationName }}</p>
        }
        <ul>
          @for (item of items(); track item.path) {
            <li>
              <a
                [routerLink]="item.path"
                routerLinkActive="current"
                ariaCurrentWhenActive="page"
                [routerLinkActiveOptions]="{ exact: item.path === '/' }"
              >
                <app-icon [name]="item.icon" />{{ item.label }}
              </a>
            </li>
          }
        </ul>
        <div class="who">
          <p class="live" [class.off]="!realtime.connected()" role="status">
            {{ realtime.connected() ? 'Live updates on' : 'Reconnecting' }}
          </p>
          <p>
            <strong>{{ auth.user()?.fullName }}</strong><br /><span>{{ role() }}</span>
          </p>
          <button type="button" (click)="logout()"><app-icon name="logout" />Sign out</button>
        </div>
      </nav>
      <main id="content" tabindex="-1"><router-outlet /></main>
      <nav class="tabs on-dark" aria-label="Shortcuts">
        @for (item of tabs; track item.path) {
          <a
            [routerLink]="item.path"
            routerLinkActive="current"
            ariaCurrentWhenActive="page"
            [routerLinkActiveOptions]="{ exact: item.path === '/' }"
            ><app-icon [name]="item.icon" />{{ item.label }}</a
          >
        }
        <button type="button" (click)="menuOpen.set(!menuOpen())" [attr.aria-expanded]="menuOpen()">
          <app-icon [name]="menuOpen() ? 'close' : 'more'" />{{ menuOpen() ? 'Close' : 'Menu' }}
        </button>
      </nav>
    </div>
  `,
  styles: `
    .skip {
      position: absolute;
      z-index: 40;
      left: var(--s4);
      padding: var(--s2) var(--s4);
      background: var(--surface);
      transform: translateY(-200%);
    }
    .skip:focus {
      transform: translateY(var(--s2));
    }
    .layout {
      min-height: 100dvh;
    }
    main {
      min-width: 0;
      padding: var(--s5) var(--s4) 6.5rem;
      outline: 0;
    }
    .rail {
      position: fixed;
      z-index: 20;
      inset: 0 0 3.75rem;
      display: none;
      flex-direction: column;
      gap: var(--s4);
      padding: var(--s5) var(--s4);
      overflow-y: auto;
      color: #e6efe8;
      background: var(--dark);
    }
    .rail.open {
      display: flex;
    }
    .brand {
      font-size: 1.25rem;
      font-weight: 750;
      letter-spacing: -0.025em;
      color: #fff;
    }
    .org-name {
      font-size: 0.875rem;
      color: #bcd0c1;
    }
    .org label {
      font-size: 0.8125rem;
      color: #bcd0c1;
    }
    .org select {
      color: #fff;
      background: #0d4422;
      border-color: #4e8a63;
    }
    .rail li a,
    .who button {
      display: flex;
      gap: var(--s3);
      align-items: center;
      width: 100%;
      min-height: 2.5rem;
      padding: 0 var(--s3);
      color: inherit;
      font: inherit;
      font-weight: 550;
      text-decoration: none;
      background: none;
      border: 0;
      border-radius: var(--radius);
      cursor: pointer;
    }
    .rail li a:hover,
    .who button:hover {
      background: #0d4422;
    }
    .rail li a.current {
      color: var(--dark);
      font-weight: 700;
      background: var(--secondary);
    }
    .who {
      display: grid;
      gap: var(--s3);
      margin-top: auto;
      padding-top: var(--s4);
      font-size: 0.875rem;
      border-top: 1px solid #1f5a35;
    }
    .who > p {
      padding-inline: var(--s3);
    }
    .who span {
      color: #bcd0c1;
    }
    .live::before {
      display: inline-block;
      width: 0.6rem;
      height: 0.6rem;
      margin-right: var(--s2);
      background: var(--secondary);
      border-radius: 50%;
      content: '';
    }
    .live.off::before {
      background: none;
      border: 2px solid var(--warning);
    }
    .tabs {
      position: fixed;
      z-index: 21;
      inset: auto 0 0;
      display: grid;
      grid-auto-columns: 1fr;
      grid-auto-flow: column;
      height: 3.75rem;
      background: var(--dark);
      border-top: 1px solid #1f5a35;
    }
    .tabs a,
    .tabs button {
      display: grid;
      gap: 1px;
      place-content: center;
      justify-items: center;
      min-width: 0;
      padding: 0;
      color: #cfdfd3;
      font: inherit;
      font-size: 0.75rem;
      font-weight: 600;
      text-decoration: none;
      background: none;
      border: 0;
      cursor: pointer;
    }
    .tabs .current {
      color: #fff;
      box-shadow: inset 0 3px var(--secondary);
    }
    @media (min-width: 48rem) {
      main {
        padding: var(--s6) var(--s6) 6.5rem;
      }
      .rail {
        right: auto;
        width: 19rem;
      }
    }
    @media (min-width: 64rem) {
      .layout {
        display: grid;
        grid-template-columns: var(--rail) minmax(0, 1fr);
      }
      .rail {
        position: sticky;
        inset: 0 auto auto;
        display: flex;
        width: auto;
        height: 100dvh;
      }
      .tabs {
        display: none;
      }
      main {
        padding: var(--s6) var(--s7) var(--s7);
      }
    }
  `,
})
export class Shell {
  protected readonly auth = inject(AuthStore);
  protected readonly realtime = inject(Realtime);
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly menuOpen = signal(false);
  protected readonly organizations = new Loader(() => this.api.organizations.list());
  protected readonly role = computed(() => ROLES[this.auth.user()?.role ?? 'operator']);

  protected readonly tabs: NavItem[] = [
    { path: '/', label: 'Overview', icon: 'overview' },
    { path: '/live', label: 'Live', icon: 'live' },
    { path: '/incidents', label: 'Incidents', icon: 'incident' },
    { path: '/advice', label: 'Advice', icon: 'advice' },
  ];
  protected readonly items = computed(() =>
    (
      [
        ...this.tabs,
        { path: '/analytics', label: 'Water and trends', icon: 'analytics' },
        { path: '/farms', label: 'Farms and zones', icon: 'farm' },
        { path: '/devices', label: 'Devices', icon: 'device' },
        { path: '/rules', label: 'Rules', icon: 'rule' },
        { path: '/users', label: 'Users', icon: 'users', show: this.auth.canManage },
        { path: '/organizations', label: 'Organizations', icon: 'organization', show: this.auth.isAdmin },
        { path: '/audit', label: 'Audit trail', icon: 'audit', show: this.auth.canManage },
        { path: '/settings', label: 'Settings', icon: 'settings' },
      ] satisfies NavItem[] as NavItem[]
    ).filter((i) => !i.show || i.show()),
  );

  constructor() {
    const feedback = inject(Feedback);
    if (this.auth.isAdmin()) this.organizations.reload();
    this.realtime.incidents$.pipe(takeUntilDestroyed()).subscribe((e) => {
      if (e.type === 'opened' || e.type === 'escalated') {
        const text = e.type === 'opened' ? e.title : `Now ${e.severity}: ${e.title}`;
        feedback.show(
          { kind: 'alert', text, link: { label: 'View incident', url: `/incidents/${e.id}` } },
          8000,
        );
      }
    });
    this.router.events
      .pipe(takeUntilDestroyed())
      .subscribe((e) => e instanceof NavigationEnd && this.menuOpen.set(false));
  }

  protected skip(event: Event): void {
    event.preventDefault();
    document.getElementById('content')?.focus();
  }

  /** Reopens the current page, so that everything on it is loaded again for the chosen organization. */
  protected async chooseOrganization(event: Event): Promise<void> {
    const id = Number((event.target as HTMLSelectElement).value);
    const found = this.organizations.data()?.data.find((o) => o.id === id);
    this.auth.organization.set(found ? { id: found.id, name: found.name } : null);
    const url = /^\/(zones|incidents)\/\d+/.test(this.router.url) ? '/' : this.router.url;
    await this.router.navigateByUrl('/switching', { skipLocationChange: true });
    await this.router.navigateByUrl(url);
  }

  protected async logout(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/login');
  }
}
