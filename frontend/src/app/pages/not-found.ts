import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<main class="page">
    <h1>This page does not exist</h1>
    <p>The address may be mistyped, or the item was removed. <a routerLink="/">Go to the overview</a></p>
  </main>`,
  styles: `
    main {
      padding: var(--s7) var(--s5);
    }
  `,
})
export class NotFoundPage {}
