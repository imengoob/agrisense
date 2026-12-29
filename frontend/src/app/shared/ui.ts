import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthStore } from '../core/auth.store';
import { Feedback } from '../core/feedback';
import type { Page } from '../core/models';
import { Dialog } from './dialog';
import { Icon } from './icon';

/** Loading, failure and empty states of a remote list or value; projects its content once there is data. */
@Component({
  selector: 'app-state',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (loader().error(); as message) {
      <div class="box error" role="alert">
        <app-icon name="incident" />
        <p>{{ message }}</p>
        <button type="button" class="btn" (click)="loader().reload()">Try again</button>
      </div>
    }
    @if (loader().data() !== null) {
      @if (empty()) {
        <div class="box">
          <p>{{ emptyText() }}</p>
          <ng-content select="[empty-action]" />
        </div>
      } @else {
        <ng-content />
      }
    } @else if (!loader().error()) {
      <div class="skeleton" role="status"><span class="sr-only">Loading</span><i></i><i></i><i></i></div>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--s3);
      min-width: 0;
    }
    .box {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s3);
      align-items: center;
      padding: var(--s4);
      color: var(--muted);
      border: 1px dashed var(--line-strong);
      border-radius: var(--radius);
    }
    .box p {
      flex: 1 1 14rem;
      max-width: 65ch;
    }
    .error {
      color: var(--critical-dark);
      background: var(--critical-tint);
      border: 0;
    }
    .skeleton {
      display: grid;
      gap: var(--s3);
    }
    i {
      height: 2.25rem;
      background: var(--line);
      border-radius: var(--radius);
      animation: pulse 1.4s ease-in-out infinite alternate;
    }
    i:nth-child(3) {
      width: 85%;
    }
    i:nth-child(4) {
      width: 60%;
    }
    @keyframes pulse {
      to {
        opacity: 0.45;
      }
    }
  `,
})
export class RemoteState {
  readonly loader = input.required<{ data: () => unknown; error: () => string | null; reload: () => void }>();
  readonly empty = input(false);
  readonly emptyText = input('Nothing here yet.');
}

@Component({
  selector: 'app-pager',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (page(); as p) {
      <nav class="row spread" aria-label="Pages">
        <span class="muted small num">{{ range() }}</span>
        @if (p.meta.totalPages > 1) {
          <span class="row">
            <button
              type="button"
              class="btn"
              [disabled]="p.meta.page <= 1"
              (click)="go.emit(p.meta.page - 1)"
            >
              Previous
            </button>
            <button
              type="button"
              class="btn"
              [disabled]="p.meta.page >= p.meta.totalPages"
              (click)="go.emit(p.meta.page + 1)"
            >
              Next
            </button>
          </span>
        }
      </nav>
    }
  `,
})
export class Pager {
  readonly page = input.required<Page<unknown> | null>();
  readonly go = output<number>();
  protected readonly range = computed(() => {
    const { page, pageSize, total } = this.page()!.meta;
    return total === 0
      ? ''
      : `${((page - 1) * pageSize + 1).toLocaleString('en-US')} to ${Math.min(page * pageSize, total).toLocaleString('en-US')} of ${total.toLocaleString('en-US')}`;
  });
}

/** Tells a platform administrator why the create buttons are missing. */
@Component({
  selector: 'app-scope-notice',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (auth.isAdmin() && !auth.organization()) {
      <p class="notice">
        You are viewing all organizations. Choose one in the navigation to add or change anything.
      </p>
    }
  `,
})
export class ScopeNotice {
  protected readonly auth = inject(AuthStore);
}

/** Toasts and confirmation dialog; placed once, in the root component. */
@Component({
  selector: 'app-feedback',
  imports: [Icon, Dialog, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="toasts" role="status" aria-live="polite">
      @for (t of feedback.toasts(); track t.id) {
        <div class="toast" [class]="t.kind">
          <app-icon [name]="t.kind === 'success' ? 'check' : 'incident'" />
          <p>
            {{ t.text }}
            @if (t.link; as l) {
              <a [routerLink]="l.url" (click)="feedback.dismiss(t.id)">{{ l.label }}</a>
            }
          </p>
          <button type="button" (click)="feedback.dismiss(t.id)" aria-label="Dismiss">
            <app-icon name="close" />
          </button>
        </div>
      }
    </div>
    @if (feedback.confirmation(); as c) {
      <app-dialog [heading]="c.title" (closed)="c.resolve(false)">
        <p>{{ c.message }}</p>
        <div class="row actions">
          <button type="button" class="btn danger solid" (click)="c.resolve(true)">{{ c.action }}</button>
          <button type="button" class="btn" (click)="c.resolve(false)">Cancel</button>
        </div>
      </app-dialog>
    }
  `,
  styles: `
    .toasts {
      position: fixed;
      z-index: 30;
      inset: auto 1rem 1rem auto;
      display: grid;
      gap: var(--s2);
      width: min(24rem, calc(100vw - 2rem));
    }
    .toast {
      display: flex;
      gap: var(--s3);
      align-items: start;
      padding: var(--s3) var(--s4);
      color: #fff;
      background: var(--dark);
      border-left: 5px solid var(--secondary);
      border-radius: var(--radius);
    }
    .toast.error {
      border-color: var(--critical);
    }
    .toast.alert {
      border-color: var(--warning);
    }
    .toast p {
      flex: 1;
      overflow-wrap: anywhere;
    }
    .toast a {
      color: #fff;
      font-weight: 700;
    }
    .toast button {
      padding: 0;
      color: inherit;
      background: none;
      border: 0;
      cursor: pointer;
    }
    .toast :focus-visible {
      outline-color: var(--secondary);
    }
    .actions {
      margin-top: var(--s5);
    }
    @media (max-width: 63.99rem) {
      .toasts {
        bottom: 5rem;
      }
    }
  `,
})
export class FeedbackOutlet {
  protected readonly feedback = inject(Feedback);
}
