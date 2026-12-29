import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { tap } from 'rxjs';
import { Api } from '../core/api';
import { AuthStore } from '../core/auth.store';
import { Feedback } from '../core/feedback';
import { messageOf } from '../core/http';
import { formatDate, ROLES } from '../core/labels';
import { Loader } from '../core/loader';
import type { IngestionKey } from '../core/models';
import { Badge } from '../shared/badge';
import { Dialog } from '../shared/dialog';
import { FormDialog, FormSpec } from '../shared/form-dialog';
import { Icon } from '../shared/icon';
import { RemoteState, ScopeNotice } from '../shared/ui';

@Component({
  imports: [Badge, Dialog, FormDialog, Icon, RemoteState, ScopeNotice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <h1>Settings</h1>
      <section class="panel row spread">
        <div>
          <h2>{{ auth.user()?.fullName }}</h2>
          <p class="muted">{{ auth.user()?.email }}, {{ role }}</p>
        </div>
        <button type="button" class="btn" (click)="changePassword()">Change password</button>
      </section>
      @if (auth.canManage()) {
        <app-scope-notice />
        @if (auth.canCreate()) {
          <section class="panel stack">
            <div class="row spread">
              <div>
                <h2>Gateway keys</h2>
                <p class="muted">A gateway, or the simulator, sends readings with one of these keys.</p>
              </div>
              <button type="button" class="btn" (click)="createKey()">
                <app-icon name="plus" />Create key
              </button>
            </div>
            <app-state
              [loader]="keys"
              [empty]="keys.data()?.length === 0"
              emptyText="No key yet: no sensor can send readings."
            >
              <table class="table">
                <caption class="sr-only">
                  Gateway keys
                </caption>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Starts with</th>
                    <th>Last used</th>
                    <th>Status</th>
                    <th><span class="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  @for (k of keys.data(); track k.id) {
                    <tr>
                      <td class="lead">
                        <strong>{{ k.name }}</strong>
                      </td>
                      <td data-label="Starts with">{{ k.prefix }}</td>
                      <td data-label="Last used" class="num">{{ date(k.lastUsedAt) }}</td>
                      <td data-label="Status"><app-badge [kind]="k.revokedAt ? 'disabled' : 'enabled'" /></td>
                      <td class="actions">
                        @if (!k.revokedAt) {
                          <button
                            type="button"
                            class="btn danger"
                            (click)="revoke(k)"
                            [attr.aria-label]="'Revoke ' + k.name"
                          >
                            Revoke
                          </button>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </app-state>
          </section>
          <section class="panel stack">
            <div>
              <h2>Refused readings</h2>
              <p class="muted">The latest readings AgriSense did not accept, and why.</p>
            </div>
            <app-state
              [loader]="rejections"
              [empty]="rejections.data()?.data?.length === 0"
              emptyText="No reading was refused."
            >
              <table class="table">
                <caption class="sr-only">
                  Refused readings
                </caption>
                <thead>
                  <tr>
                    <th>Serial number</th>
                    <th>Reason</th>
                    <th>Received</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of rejections.data()?.data; track r.id) {
                    <tr>
                      <td class="lead">{{ r.serial }}</td>
                      <td data-label="Reason">{{ r.detail }}</td>
                      <td data-label="Received" class="num">{{ date(r.receivedAt) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </app-state>
          </section>
        }
      }
    </div>
    @if (dialog(); as spec) {
      <app-form-dialog [spec]="spec" (closed)="dialog.set(null)" (saved)="dialog.set(null); keys.reload()" />
    }
    @if (newKey(); as key) {
      <app-dialog heading="Copy this key now" (closed)="newKey.set(null)">
        <div class="stack">
          <p>It is shown only once. Store it where the gateway reads its configuration.</p>
          <input readonly aria-label="Gateway key" [value]="key" (focus)="$any($event.target).select()" />
          <button type="button" class="btn primary" (click)="copy(key)">Copy key</button>
        </div>
      </app-dialog>
    }
  `,
})
export class SettingsPage {
  private readonly api = inject(Api);
  protected readonly auth = inject(AuthStore);
  private readonly feedback = inject(Feedback);
  private readonly router = inject(Router);
  protected readonly role = ROLES[this.auth.user()!.role];
  protected readonly date = formatDate;
  protected readonly dialog = signal<FormSpec | null>(null);
  protected readonly newKey = signal<string | null>(null);
  protected readonly keys = new Loader(() => this.api.keys());
  protected readonly rejections = new Loader(() => this.api.rejections({ pageSize: 10 }));

  constructor() {
    if (this.auth.canCreate()) {
      this.keys.reload();
      this.rejections.reload();
    }
    inject(DestroyRef).onDestroy(() => [this.keys, this.rejections].forEach((l) => l.destroy()));
  }

  protected createKey(): void {
    this.dialog.set({
      heading: 'Create gateway key',
      action: 'Create key',
      done: 'Key created',
      fields: [
        { key: 'name', label: 'Name', required: true, minLength: 2, hint: 'Where the key will be used' },
      ],
      submit: (v) => this.api.createKey(String(v['name'])).pipe(tap((k) => this.newKey.set(k.key!))),
    });
  }

  protected async revoke(k: IngestionKey): Promise<void> {
    if (
      !(await this.feedback.confirm(
        `Revoke ${k.name}?`,
        'Gateways using this key are refused at once. This cannot be undone.',
        'Revoke key',
      ))
    )
      return;
    this.api.revokeKey(k.id).subscribe({
      next: () => {
        this.feedback.success(`${k.name} revoked`);
        this.keys.reload();
      },
      error: (e) => this.feedback.error(messageOf(e)),
    });
  }

  protected async copy(key: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(key);
      this.feedback.success('Key copied');
    } catch {
      this.feedback.error('The browser refused access to the clipboard. Select the key and copy it by hand.');
    }
  }

  protected changePassword(): void {
    this.dialog.set({
      heading: 'Change password',
      action: 'Change password',
      done: 'Password changed. Sign in with the new one.',
      fields: [
        { key: 'currentPassword', label: 'Current password', type: 'password', required: true },
        {
          key: 'newPassword',
          label: 'New password',
          type: 'password',
          required: true,
          minLength: 10,
          hint: 'At least 10 characters. You will be signed out everywhere.',
        },
      ],
      submit: (v) =>
        this.api
          .changePassword(v)
          .pipe(tap(() => void this.auth.logout().then(() => this.router.navigateByUrl('/login')))),
    });
  }
}
