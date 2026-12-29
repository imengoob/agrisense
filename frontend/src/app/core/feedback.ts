import { Injectable, signal } from '@angular/core';

export interface Toast {
  id: number;
  kind: 'success' | 'error' | 'alert';
  text: string;
  link?: { label: string; url: string };
}
export interface Confirmation {
  title: string;
  message: string;
  action: string;
  resolve: (ok: boolean) => void;
}

@Injectable({ providedIn: 'root' })
export class Feedback {
  private nextId = 1;
  readonly toasts = signal<Toast[]>([]);
  readonly confirmation = signal<Confirmation | null>(null);

  success = (text: string) => this.show({ kind: 'success', text });
  error = (text: string) => this.show({ kind: 'error', text }, 9000);

  show(toast: Omit<Toast, 'id'>, ms = 5000): void {
    const id = this.nextId++;
    // At most three at once, so that a burst of alerts never hides the page.
    this.toasts.update((list) => [...list.slice(-2), { ...toast, id }]);
    setTimeout(() => this.dismiss(id), ms);
  }

  dismiss(id: number): void {
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }

  /** Asks before an action that is destructive or hard to undo. */
  confirm(title: string, message: string, action: string): Promise<boolean> {
    return new Promise((resolve) =>
      this.confirmation.set({
        title,
        message,
        action,
        resolve: (ok) => {
          this.confirmation.set(null);
          resolve(ok);
        },
      }),
    );
  }
}
