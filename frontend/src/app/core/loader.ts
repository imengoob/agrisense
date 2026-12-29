import { signal } from '@angular/core';
import { Observable, Subscription } from 'rxjs';
import { messageOf } from './http';

/**
 * State of one remote value. `reload` keeps the previous data visible while the new one loads, and a newer
 * call cancels an older one, so a slow response can never overwrite a recent one.
 */
export class Loader<T> {
  readonly data = signal<T | null>(null);
  readonly error = signal<string | null>(null);
  readonly loading = signal(false);
  private subscription?: Subscription;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly fetch: () => Observable<T>) {}

  reload = (): void => {
    this.subscription?.unsubscribe();
    this.loading.set(true);
    this.subscription = this.fetch().subscribe({
      next: (value) => {
        this.data.set(value);
        this.error.set(null);
        this.loading.set(false);
      },
      error: (e) => {
        this.error.set(messageOf(e));
        this.loading.set(false);
      },
    });
  };

  /** Groups bursts of live events into one request. */
  reloadSoon = (delayMs = 800): void => {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.reload();
    }, delayMs);
  };

  destroy(): void {
    this.subscription?.unsubscribe();
    clearTimeout(this.timer);
  }
}
