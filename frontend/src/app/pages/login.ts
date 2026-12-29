import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthStore } from '../core/auth.store';
import { messageOf } from '../core/http';
import { SoilCore } from '../shared/soil-core';

@Component({
  imports: [ReactiveFormsModule, SoilCore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="split">
      <section class="field-side" aria-hidden="true">
        <p class="claim">Water the zones that need it. Leave the rest alone.</p>
        <div class="cores">
          <app-soil-core [value]="29" [min]="22" [max]="34" /><app-soil-core
            [value]="25"
            [min]="20"
            [max]="32"
          />
          <app-soil-core [value]="13" [min]="26" [max]="38" /><app-soil-core
            [value]="35"
            [min]="28"
            [max]="40"
          />
          <app-soil-core [value]="21" [min]="14" [max]="26" /><app-soil-core
            [value]="24"
            [min]="16"
            [max]="28"
          />
        </div>
      </section>
      <main>
        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <p class="brand">AgriSense</p>
          <h1>Sign in</h1>
          <div class="field">
            <label for="email">Email</label>
            <input
              id="email"
              type="email"
              formControlName="email"
              autocomplete="username"
              [attr.aria-invalid]="invalid('email')"
              aria-describedby="email-error"
            />
            <p id="email-error" class="field-error">
              {{ invalid('email') ? 'Enter an address such as name@example.com' : '' }}
            </p>
          </div>
          <div class="field">
            <label for="password">Password</label>
            <input
              id="password"
              type="password"
              formControlName="password"
              autocomplete="current-password"
              [attr.aria-invalid]="invalid('password')"
              aria-describedby="password-error"
            />
            <p id="password-error" class="field-error">
              {{ invalid('password') ? 'Enter your password' : '' }}
            </p>
          </div>
          @if (error()) {
            <p class="field-error" role="alert">{{ error() }}</p>
          }
          <button class="btn primary" [disabled]="busy()">{{ busy() ? 'Signing in' : 'Sign in' }}</button>
          <p class="muted small">No account? Ask the farm manager of your organization to create one.</p>
        </form>
      </main>
    </div>
  `,
  styles: `
    .split {
      display: grid;
      min-height: 100dvh;
    }
    .field-side {
      display: none;
    }
    main {
      display: grid;
      place-items: center;
      padding: var(--s5);
    }
    form {
      display: grid;
      gap: var(--s4);
      width: min(100%, 22rem);
    }
    .brand {
      color: var(--primary);
      font-size: 1.125rem;
      font-weight: 750;
      letter-spacing: -0.02em;
    }
    @media (min-width: 60rem) {
      .split {
        grid-template-columns: 1.15fr 1fr;
      }
      .field-side {
        display: flex;
        flex-direction: column;
        gap: var(--s7);
        justify-content: space-between;
        padding: 12vh 0 0 var(--s7);
        overflow: hidden;
        color: #fff;
        background: var(--dark);
      }
      .claim {
        max-width: 13ch;
        font-size: clamp(2.5rem, 4.4vw, 4rem);
        font-weight: 700;
        line-height: 1.04;
        letter-spacing: -0.035em;
      }
      .cores {
        display: flex;
        gap: var(--s5);
        --core-height: 38vh;
        margin-bottom: -12px;
      }
      .cores app-soil-core {
        flex: 1 1 0;
      }
    }
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  readonly returnUrl = input<string>();
  protected readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });
  protected readonly busy = signal(false);
  protected readonly tried = signal(false);
  protected readonly error = signal<string | null>(null);

  protected invalid(key: 'email' | 'password'): boolean {
    return this.form.controls[key].invalid && this.tried();
  }

  protected async submit(): Promise<void> {
    this.tried.set(true);
    this.error.set(null);
    if (this.form.invalid) return;
    this.busy.set(true);
    try {
      const { email, password } = this.form.getRawValue();
      await this.auth.login(email, password);
      const target = this.returnUrl();
      // Only paths inside the application are followed, never an absolute or protocol-relative address.
      await this.router.navigateByUrl(
        target && /^\/(?!\/)/.test(target) && !target.startsWith('/login') ? target : '/',
      );
    } catch (e) {
      this.error.set(messageOf(e));
    } finally {
      this.busy.set(false);
    }
  }
}
