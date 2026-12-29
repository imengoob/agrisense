import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { FormControl, FormRecord, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { Observable } from 'rxjs';
import { fieldErrors, messageOf } from '../core/http';
import { Feedback } from '../core/feedback';
import { Dialog } from './dialog';

export interface FieldSpec {
  key: string;
  label: string;
  type?: 'text' | 'email' | 'password' | 'number' | 'select' | 'checkbox' | 'textarea';
  options?: { value: string | number; label: string }[];
  /** First, empty choice of an optional select. */
  emptyLabel?: string;
  hint?: string;
  required?: boolean;
  min?: number;
  max?: number;
  minLength?: number;
  value?: unknown;
  /** Hides the field, and leaves it out of the submitted value, depending on the other fields. */
  showIf?: (value: Record<string, unknown>) => boolean;
}
export interface FormSpec {
  heading: string;
  action: string;
  done: string;
  fields: FieldSpec[];
  submit: (value: Record<string, unknown>) => Observable<unknown>;
}

/** Renders any create or edit form from its description, with client and server validation. */
@Component({
  selector: 'app-form-dialog',
  imports: [ReactiveFormsModule, Dialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog [heading]="spec().heading" (closed)="closed.emit()">
      <form [formGroup]="form" (ngSubmit)="submit()" class="stack" novalidate>
        @for (f of visible(); track f.key) {
          <div class="field" [class.check]="f.type === 'checkbox'">
            <label [for]="'f-' + f.key"
              >{{ f.label }}{{ f.required || f.type === 'checkbox' ? '' : ' (optional)' }}</label
            >
            @switch (f.type) {
              @case ('select') {
                <select
                  [id]="'f-' + f.key"
                  [formControlName]="f.key"
                  [attr.aria-invalid]="!!errorOf(f)"
                  [attr.aria-describedby]="'d-' + f.key"
                >
                  @if (!f.required || f.value === undefined || f.value === null) {
                    <option [ngValue]="null">{{ f.emptyLabel ?? 'Choose' }}</option>
                  }
                  @for (o of f.options; track o.value) {
                    <option [ngValue]="o.value">{{ o.label }}</option>
                  }
                </select>
              }
              @case ('checkbox') {
                <input
                  type="checkbox"
                  [id]="'f-' + f.key"
                  [formControlName]="f.key"
                  [attr.aria-describedby]="'d-' + f.key"
                />
              }
              @case ('textarea') {
                <textarea
                  [id]="'f-' + f.key"
                  [formControlName]="f.key"
                  [attr.aria-invalid]="!!errorOf(f)"
                  [attr.aria-describedby]="'d-' + f.key"
                ></textarea>
              }
              @case ('number') {
                <input
                  type="number"
                  step="any"
                  [id]="'f-' + f.key"
                  [formControlName]="f.key"
                  [attr.aria-invalid]="!!errorOf(f)"
                  [attr.aria-describedby]="'d-' + f.key"
                />
              }
              @default {
                <input
                  [type]="f.type ?? 'text'"
                  [id]="'f-' + f.key"
                  [formControlName]="f.key"
                  [attr.aria-invalid]="!!errorOf(f)"
                  [attr.aria-describedby]="'d-' + f.key"
                  [attr.autocomplete]="f.type === 'password' ? 'new-password' : 'off'"
                />
              }
            }
            <div [id]="'d-' + f.key">
              @if (errorOf(f); as message) {
                <p class="field-error">{{ message }}</p>
              } @else if (f.hint) {
                <p class="muted small">{{ f.hint }}</p>
              }
            </div>
          </div>
        }
        @if (failure()) {
          <p class="field-error" role="alert">{{ failure() }}</p>
        }
        <div class="row">
          <button class="btn primary" [disabled]="saving()">{{ saving() ? 'Saving' : spec().action }}</button>
          <button type="button" class="btn" (click)="closed.emit()">Cancel</button>
        </div>
      </form>
    </app-dialog>
  `,
  styles: `
    .check {
      grid-template-columns: 1fr auto;
      align-items: center;
    }
    .check > div {
      grid-column: 1 / -1;
    }
    .row {
      margin-top: var(--s2);
    }
  `,
})
export class FormDialog implements OnInit {
  private readonly feedback = inject(Feedback);
  readonly spec = input.required<FormSpec>();
  readonly closed = output<void>();
  readonly saved = output<unknown>();

  protected readonly form = new FormRecord<FormControl<unknown>>({});
  private readonly value = signal<Record<string, unknown>>({});
  private readonly server = signal<Record<string, string>>({});
  protected readonly tried = signal(false);
  protected readonly saving = signal(false);
  protected readonly failure = signal<string | null>(null);
  protected readonly visible = computed(() =>
    this.spec().fields.filter((f) => !f.showIf || f.showIf(this.value())),
  );

  ngOnInit(): void {
    for (const f of this.spec().fields) {
      const validators: ValidatorFn[] = [];
      if (f.required) validators.push(Validators.required);
      if (f.min !== undefined) validators.push(Validators.min(f.min));
      if (f.max !== undefined) validators.push(Validators.max(f.max));
      if (f.minLength) validators.push(Validators.minLength(f.minLength));
      if (f.type === 'email') validators.push(Validators.email);
      this.form.addControl(
        f.key,
        new FormControl(f.value ?? (f.type === 'checkbox' ? false : null), { validators }),
      );
    }
    this.sync();
    this.form.valueChanges.subscribe(() => {
      this.sync();
      this.server.set({});
    });
  }

  protected errorOf(f: FieldSpec): string | null {
    const fromServer = this.server()[f.key];
    if (fromServer) return fromServer;
    const control = this.form.controls[f.key];
    if (!control.errors || !(this.tried() || control.touched)) return null;
    if (control.errors['required']) return f.type === 'select' ? 'Choose an option' : 'Fill in this field';
    if (control.errors['email']) return 'Enter an address such as name@example.com';
    if (control.errors['minlength']) return `Use at least ${f.minLength} characters`;
    if (control.errors['min']) return `Must be ${f.min} or more`;
    return `Must be ${f.max} or less`;
  }

  protected submit(): void {
    this.tried.set(true);
    this.failure.set(null);
    const fields = this.visible();
    if (fields.some((f) => this.form.controls[f.key].invalid)) return;
    const value = Object.fromEntries(
      fields.map((f) => [f.key, this.form.value[f.key] === '' ? null : this.form.value[f.key]]),
    );
    this.saving.set(true);
    this.spec()
      .submit(value)
      .subscribe({
        next: (result) => {
          this.feedback.success(this.spec().done);
          this.saved.emit(result);
        },
        error: (e) => {
          this.saving.set(false);
          this.server.set(fieldErrors(e));
          this.failure.set(messageOf(e));
        },
      });
  }

  private sync(): void {
    this.value.set({ ...this.form.value });
  }
}
