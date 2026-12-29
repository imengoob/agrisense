import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { FeedbackOutlet } from './shared/ui';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, FeedbackOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<router-outlet /><app-feedback />`,
})
export class App {}
