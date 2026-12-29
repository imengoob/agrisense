import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { Api } from '../core/api';
import { Feedback } from '../core/feedback';
import { messageOf } from '../core/http';
import { formatDate } from '../core/labels';
import { Loader } from '../core/loader';
import type { Organization } from '../core/models';
import { Badge } from '../shared/badge';
import { FormDialog, FormSpec } from '../shared/form-dialog';
import { Icon } from '../shared/icon';
import { RemoteState } from '../shared/ui';

@Component({
  imports: [Badge, FormDialog, Icon, RemoteState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Organizations</h1>
          <p>Each organization sees only its own farms, users and data.</p>
        </div>
        <button type="button" class="btn primary" (click)="edit()">
          <app-icon name="plus" />Add organization
        </button>
      </header>
      <section class="panel">
        <app-state [loader]="organizations">
          <table class="table">
            <caption class="sr-only">
              Organizations
            </caption>
            <thead>
              <tr>
                <th>Name</th>
                <th>Status</th>
                <th>Created</th>
                <th><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (o of organizations.data()?.data; track o.id) {
                <tr>
                  <td class="lead">
                    <strong>{{ o.name }}</strong>
                  </td>
                  <td data-label="Status"><app-badge [kind]="o.archivedAt ? 'archived' : 'enabled'" /></td>
                  <td data-label="Created" class="num">{{ date(o.createdAt) }}</td>
                  <td class="actions">
                    <button
                      type="button"
                      class="btn quiet"
                      (click)="edit(o)"
                      [attr.aria-label]="'Rename ' + o.name"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      class="btn quiet"
                      (click)="toggle(o)"
                      [attr.aria-label]="(o.archivedAt ? 'Restore ' : 'Archive ') + o.name"
                    >
                      {{ o.archivedAt ? 'Restore' : 'Archive' }}
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </app-state>
      </section>
    </div>
    @if (dialog(); as spec) {
      <app-form-dialog
        [spec]="spec"
        (closed)="dialog.set(null)"
        (saved)="dialog.set(null); organizations.reload()"
      />
    }
  `,
})
export class OrganizationsPage {
  private readonly api = inject(Api);
  private readonly feedback = inject(Feedback);
  protected readonly date = formatDate;
  protected readonly dialog = signal<FormSpec | null>(null);
  protected readonly organizations = new Loader(() => this.api.organizations.list({ includeArchived: true }));

  constructor() {
    this.organizations.reload();
    inject(DestroyRef).onDestroy(() => this.organizations.destroy());
  }

  protected edit(o?: Organization): void {
    this.dialog.set({
      heading: o ? 'Rename organization' : 'Add organization',
      action: o ? 'Save changes' : 'Add organization',
      done: o
        ? 'Organization renamed'
        : 'Organization added. Reload the page to select it in the navigation.',
      fields: [{ key: 'name', label: 'Name', required: true, minLength: 2, value: o?.name }],
      submit: (v) => (o ? this.api.organizations.update(o.id, v) : this.api.organizations.create(v)),
    });
  }

  protected async toggle(o: Organization): Promise<void> {
    if (
      !o.archivedAt &&
      !(await this.feedback.confirm(
        `Archive ${o.name}?`,
        'All its users are signed out and its sensors are refused until you restore it. Nothing is deleted.',
        'Archive organization',
      ))
    )
      return;
    (o.archivedAt ? this.api.organizations.restore(o.id) : this.api.organizations.archive(o.id)).subscribe({
      next: () => {
        this.feedback.success(`${o.name} ${o.archivedAt ? 'restored' : 'archived'}`);
        this.organizations.reload();
      },
      error: (e) => this.feedback.error(messageOf(e)),
    });
  }
}
