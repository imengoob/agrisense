import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { Api } from '../core/api';
import { AuthStore } from '../core/auth.store';
import { Feedback } from '../core/feedback';
import { messageOf } from '../core/http';
import { formatDate, ROLES } from '../core/labels';
import { Loader } from '../core/loader';
import type { Role, User } from '../core/models';
import { Badge } from '../shared/badge';
import { FormDialog, FormSpec } from '../shared/form-dialog';
import { Icon } from '../shared/icon';
import { Pager, RemoteState, ScopeNotice } from '../shared/ui';

@Component({
  imports: [Badge, FormDialog, Icon, Pager, RemoteState, ScopeNotice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Users</h1>
          <p>
            Managers configure everything in their organization. Operators read data and handle incidents.
          </p>
        </div>
        @if (auth.canCreate()) {
          <button type="button" class="btn primary" (click)="edit()"><app-icon name="plus" />Add user</button>
        }
      </header>
      <app-scope-notice />
      <section class="panel stack">
        <app-state [loader]="users">
          <table class="table">
            <caption class="sr-only">
              Users
            </caption>
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Access</th>
                <th>Last sign-in</th>
                <th><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (u of users.data()?.data; track u.id) {
                <tr>
                  <td class="lead">
                    <strong>{{ u.fullName }}</strong><br /><span class="muted small">{{ u.email }}</span>
                  </td>
                  <td data-label="Role">{{ role(u) }}</td>
                  <td data-label="Access"><app-badge [kind]="u.isActive ? 'enabled' : 'disabled'" /></td>
                  <td data-label="Last sign-in" class="num">{{ date(u.lastLoginAt) }}</td>
                  <td class="actions">
                    <button
                      type="button"
                      class="btn quiet"
                      (click)="edit(u)"
                      [attr.aria-label]="'Edit ' + u.fullName"
                    >
                      Edit
                    </button>
                    @if (u.id !== auth.user()?.id) {
                      <button
                        type="button"
                        class="btn quiet"
                        (click)="toggle(u)"
                        [attr.aria-label]="(u.isActive ? 'Block access: ' : 'Allow access: ') + u.fullName"
                      >
                        {{ u.isActive ? 'Block access' : 'Allow access' }}
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
          <app-pager [page]="users.data()" (go)="page = $event; users.reload()" />
        </app-state>
      </section>
    </div>
    @if (dialog(); as spec) {
      <app-form-dialog [spec]="spec" (closed)="dialog.set(null)" (saved)="dialog.set(null); users.reload()" />
    }
  `,
})
export class UsersPage {
  private readonly api = inject(Api);
  protected readonly auth = inject(AuthStore);
  private readonly feedback = inject(Feedback);
  protected readonly date = formatDate;
  protected readonly role = (u: User) => ROLES[u.role];
  protected readonly dialog = signal<FormSpec | null>(null);
  protected page = 1;
  protected readonly users = new Loader(() => this.api.users.list({ page: this.page, pageSize: 20 }));

  constructor() {
    this.users.reload();
    inject(DestroyRef).onDestroy(() => this.users.destroy());
  }

  protected edit(u?: User): void {
    const roles: Role[] = u?.role === 'platform_admin' ? ['platform_admin'] : ['farm_manager', 'operator'];
    this.dialog.set({
      heading: u ? 'Edit user' : 'Add user',
      action: u ? 'Save changes' : 'Add user',
      done: u ? 'User saved' : 'User added',
      fields: [
        { key: 'fullName', label: 'Full name', required: true, minLength: 2, value: u?.fullName },
        ...(u ? [] : [{ key: 'email', label: 'Email', type: 'email' as const, required: true }]),
        ...(u?.id === this.auth.user()?.id
          ? []
          : [
              {
                key: 'role',
                label: 'Role',
                type: 'select' as const,
                required: true,
                options: roles.map((r) => ({ value: r, label: ROLES[r] })),
                value: u?.role ?? 'operator',
              },
            ]),
        {
          key: 'password',
          label: u ? 'New password' : 'Password',
          type: 'password',
          required: !u,
          minLength: 10,
          hint: u
            ? 'Leave empty to keep the current one. A new password signs the user out everywhere.'
            : 'At least 10 characters',
        },
      ],
      submit: (v) => {
        const body = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null));
        return u ? this.api.users.update(u.id, body) : this.api.users.create(body);
      },
    });
  }

  protected async toggle(u: User): Promise<void> {
    if (
      u.isActive &&
      !(await this.feedback.confirm(
        `Block ${u.fullName}?`,
        'They are signed out at once and cannot sign in again until you allow it.',
        'Block access',
      ))
    )
      return;
    this.api.users.update(u.id, { isActive: !u.isActive }).subscribe({
      next: () => {
        this.feedback.success(`${u.fullName} ${u.isActive ? 'is blocked' : 'can sign in again'}`);
        this.users.reload();
      },
      error: (e) => this.feedback.error(messageOf(e)),
    });
  }
}
