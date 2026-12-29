import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  output,
  viewChild,
} from '@angular/core';
import { Icon } from './icon';

let nextId = 0;

/** Native modal dialog: the browser traps the focus, closes on Escape and restores the focus afterwards. */
@Component({
  selector: 'app-dialog',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog [attr.aria-labelledby]="id" (cancel)="$event.preventDefault(); closed.emit()">
      <header>
        <h2 [id]="id">{{ heading() }}</h2>
        <button type="button" class="btn quiet" (click)="closed.emit()" aria-label="Close">
          <app-icon name="close" />
        </button>
      </header>
      <ng-content />
    </dialog>
  `,
  styles: `
    dialog {
      width: min(36rem, calc(100vw - 1.5rem));
      max-height: calc(100dvh - 1.5rem);
      padding: var(--s5);
      overflow: auto;
      color: inherit;
      background: var(--surface);
      border: 0;
      border-radius: var(--radius-l);
    }
    dialog::backdrop {
      background: rgb(5 46 22 / 0.55);
    }
    header {
      display: flex;
      gap: var(--s3);
      align-items: center;
      justify-content: space-between;
      margin-bottom: var(--s4);
    }
  `,
})
export class Dialog {
  readonly heading = input.required<string>();
  readonly closed = output<void>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly id = `dialog-${nextId++}`;

  constructor() {
    afterNextRender(() => {
      const element = this.dialog().nativeElement;
      if (!element.open) element.showModal();
      element.querySelector<HTMLElement>('input, select, textarea')?.focus();
    });
  }
}
