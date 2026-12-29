import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { forkJoin, map } from 'rxjs';
import { Api, Collection } from '../core/api';
import { AuthStore } from '../core/auth.store';
import { Feedback } from '../core/feedback';
import { messageOf } from '../core/http';
import { formatNumber } from '../core/labels';
import { Loader } from '../core/loader';
import type { Crop, Farm, Zone } from '../core/models';
import { Badge } from '../shared/badge';
import { FormDialog, FormSpec } from '../shared/form-dialog';
import { Icon } from '../shared/icon';
import { RemoteState, ScopeNotice } from '../shared/ui';

const SOILS = ['sandy', 'loamy', 'clay', 'silty'].map((value) => ({
  value,
  label: value[0].toUpperCase() + value.slice(1),
}));

@Component({
  imports: [RouterLink, Badge, FormDialog, Icon, RemoteState, ScopeNotice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Farms and zones</h1>
          <p>A zone is a parcel irrigated as one unit. Its crop defines the optimal soil moisture.</p>
        </div>
        <div class="row">
          <label class="row small"
            ><input type="checkbox" (change)="archived.set($any($event.target).checked); view.reload()" />Show
            archived</label
          >
          @if (auth.canCreate()) {
            <button type="button" class="btn primary" (click)="editFarm()">
              <app-icon name="plus" />Add farm
            </button>
          }
        </div>
      </header>
      <app-scope-notice />
      <app-state
        [loader]="view"
        [empty]="view.data()?.farms?.length === 0"
        emptyText="No farm yet. Add the first one to start."
      >
        @for (f of view.data()?.farms; track f.id) {
          <section class="panel stack">
            <div class="row spread">
              <div>
                <h2>
                  {{ f.name }}
                  @if (f.archivedAt) {
                    <app-badge kind="archived" />
                  }
                </h2>
                <p class="muted">{{ f.location }}</p>
              </div>
              @if (auth.canManage()) {
                <div class="row">
                  @if (f.archivedAt) {
                    <button type="button" class="btn" (click)="restore(api.farms, f)">Restore farm</button>
                  } @else {
                    <button type="button" class="btn" (click)="editZone(f)">
                      <app-icon name="plus" />Add zone
                    </button>
                    <button
                      type="button"
                      class="btn quiet"
                      (click)="editFarm(f)"
                      [attr.aria-label]="'Edit ' + f.name"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      class="btn quiet"
                      (click)="archive(api.farms, f, 'farm')"
                      [attr.aria-label]="'Archive ' + f.name"
                    >
                      Archive
                    </button>
                  }
                </div>
              }
            </div>
            <table class="table">
              <caption class="sr-only">
                Zones of
                {{
                  f.name
                }}
              </caption>
              <thead>
                <tr>
                  <th>Zone</th>
                  <th>Crop</th>
                  <th>Soil</th>
                  <th class="right">Area</th>
                  <th class="right">Baseline use</th>
                  <th><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                @for (z of zonesOf(f); track z.id) {
                  <tr>
                    <td class="lead">
                      <a [routerLink]="['/zones', z.id]">{{ z.name }}</a>
                      @if (z.archivedAt) {
                        <app-badge kind="archived" />
                      }
                    </td>
                    <td data-label="Crop">{{ z.crop?.name ?? 'None' }}</td>
                    <td data-label="Soil">{{ z.soilType }}</td>
                    <td data-label="Area" class="right num">{{ number(z.areaM2) }} m²</td>
                    <td data-label="Baseline use" class="right num">{{ z.baselineLM2Day }} L/m²/day</td>
                    <td class="actions">
                      @if (auth.canManage()) {
                        @if (z.archivedAt) {
                          <button type="button" class="btn quiet" (click)="restore(api.zones, z)">
                            Restore
                          </button>
                        } @else {
                          <button
                            type="button"
                            class="btn quiet"
                            (click)="editZone(f, z)"
                            [attr.aria-label]="'Edit ' + z.name"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            class="btn quiet"
                            (click)="archive(api.zones, z, 'zone')"
                            [attr.aria-label]="'Archive ' + z.name"
                          >
                            Archive
                          </button>
                        }
                      }
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="6" class="lead muted">No zone in this farm yet.</td>
                  </tr>
                }
              </tbody>
            </table>
          </section>
        }
        <section class="panel stack">
          <div class="row spread">
            <h2>Crops</h2>
            @if (auth.canCreate()) {
              <button type="button" class="btn" (click)="editCrop()"><app-icon name="plus" />Add crop</button>
            }
          </div>
          <table class="table">
            <caption class="sr-only">
              Crops
            </caption>
            <thead>
              <tr>
                <th>Crop</th>
                <th>Variety</th>
                <th class="right">Optimal moisture</th>
                <th class="right">Root depth</th>
                <th><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (c of view.data()?.crops; track c.id) {
                <tr>
                  <td class="lead">
                    <strong>{{ c.name }}</strong>
                    @if (c.archivedAt) {
                      <app-badge kind="archived" />
                    }
                  </td>
                  <td data-label="Variety">{{ c.variety ?? 'Not set' }}</td>
                  <td data-label="Optimal moisture" class="right num">
                    {{ c.moistureMin }} to {{ c.moistureMax }} %
                  </td>
                  <td data-label="Root depth" class="right num">{{ c.rootDepthCm }} cm</td>
                  <td class="actions">
                    @if (auth.canManage()) {
                      @if (c.archivedAt) {
                        <button type="button" class="btn quiet" (click)="restore(api.crops, c)">
                          Restore
                        </button>
                      } @else {
                        <button
                          type="button"
                          class="btn quiet"
                          (click)="editCrop(c)"
                          [attr.aria-label]="'Edit ' + c.name"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          class="btn quiet"
                          (click)="archive(api.crops, c, 'crop')"
                          [attr.aria-label]="'Archive ' + c.name"
                        >
                          Archive
                        </button>
                      }
                    }
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="5" class="lead muted">No crop yet.</td>
                </tr>
              }
            </tbody>
          </table>
        </section>
      </app-state>
    </div>
    @if (dialog(); as spec) {
      <app-form-dialog [spec]="spec" (closed)="dialog.set(null)" (saved)="dialog.set(null); view.reload()" />
    }
  `,
})
export class FarmsPage {
  protected readonly api = inject(Api);
  protected readonly auth = inject(AuthStore);
  private readonly feedback = inject(Feedback);
  protected readonly archived = signal(false);
  protected readonly dialog = signal<FormSpec | null>(null);
  protected readonly number = formatNumber;
  protected readonly view = new Loader(() => {
    const q = { includeArchived: this.archived() };
    return forkJoin({
      farms: this.api.farms.list(q),
      zones: this.api.zones.list(q),
      crops: this.api.crops.list(q),
    }).pipe(map(({ farms, zones, crops }) => ({ farms: farms.data, zones: zones.data, crops: crops.data })));
  });
  private readonly zones = computed(() => this.view.data()?.zones ?? []);

  constructor() {
    this.view.reload();
    inject(DestroyRef).onDestroy(() => this.view.destroy());
  }

  protected zonesOf = (f: Farm) => this.zones().filter((z) => z.farmId === f.id);

  protected editFarm(f?: Farm): void {
    this.dialog.set({
      heading: f ? 'Edit farm' : 'Add farm',
      action: f ? 'Save changes' : 'Add farm',
      done: f ? 'Farm saved' : 'Farm added',
      fields: [
        { key: 'name', label: 'Name', required: true, minLength: 2, value: f?.name },
        {
          key: 'location',
          label: 'Location',
          required: true,
          minLength: 2,
          value: f?.location,
          hint: 'Town and governorate',
        },
        { key: 'latitude', label: 'Latitude', type: 'number', min: -90, max: 90, value: f?.latitude },
        { key: 'longitude', label: 'Longitude', type: 'number', min: -180, max: 180, value: f?.longitude },
      ],
      submit: (v) => (f ? this.api.farms.update(f.id, v) : this.api.farms.create(v)),
    });
  }

  protected editZone(f: Farm, z?: Zone): void {
    const crops = (this.view.data()?.crops ?? []).filter(
      (c) => !c.archivedAt && c.organizationId === f.organizationId,
    );
    this.dialog.set({
      heading: z ? 'Edit zone' : `Add zone to ${f.name}`,
      action: z ? 'Save changes' : 'Add zone',
      done: z ? 'Zone saved' : 'Zone added',
      fields: [
        { key: 'name', label: 'Name', required: true, minLength: 2, value: z?.name },
        {
          key: 'cropId',
          label: 'Crop',
          type: 'select',
          options: crops.map((c) => ({ value: c.id, label: c.name })),
          value: z?.cropId,
          emptyLabel: 'No crop',
        },
        { key: 'areaM2', label: 'Area in m²', type: 'number', required: true, min: 1, value: z?.areaM2 },
        {
          key: 'soilType',
          label: 'Soil',
          type: 'select',
          required: true,
          options: SOILS,
          value: z?.soilType,
        },
        {
          key: 'irrigationEfficiency',
          label: 'Irrigation efficiency',
          type: 'number',
          required: true,
          min: 0.3,
          max: 1,
          value: z?.irrigationEfficiency ?? 0.85,
          hint: 'Share of the water that reaches the roots: about 0.9 for drip, 0.75 for sprinklers',
        },
        {
          key: 'baselineLM2Day',
          label: 'Baseline water use in L/m²/day',
          type: 'number',
          required: true,
          min: 0,
          max: 100,
          value: z?.baselineLM2Day,
          hint: 'What the zone used before AgriSense. Savings are estimated against it.',
        },
      ],
      submit: (v) => (z ? this.api.zones.update(z.id, v) : this.api.zones.create({ ...v, farmId: f.id })),
    });
  }

  protected editCrop(c?: Crop): void {
    this.dialog.set({
      heading: c ? 'Edit crop' : 'Add crop',
      action: c ? 'Save changes' : 'Add crop',
      done: c ? 'Crop saved' : 'Crop added',
      fields: [
        { key: 'name', label: 'Name', required: true, minLength: 2, value: c?.name },
        { key: 'variety', label: 'Variety', value: c?.variety },
        {
          key: 'moistureMin',
          label: 'Lowest optimal moisture in %',
          type: 'number',
          required: true,
          min: 0,
          max: 100,
          value: c?.moistureMin,
        },
        {
          key: 'moistureMax',
          label: 'Highest optimal moisture in %',
          type: 'number',
          required: true,
          min: 0,
          max: 100,
          value: c?.moistureMax,
        },
        {
          key: 'rootDepthCm',
          label: 'Root depth in cm',
          type: 'number',
          required: true,
          min: 5,
          max: 300,
          value: c?.rootDepthCm,
        },
      ],
      submit: (v) => (c ? this.api.crops.update(c.id, v) : this.api.crops.create(v)),
    });
  }

  protected async archive<T extends { id: number; name: string }>(
    collection: Collection<T>,
    row: T,
    label: string,
  ): Promise<void> {
    if (
      !(await this.feedback.confirm(
        `Archive ${row.name}?`,
        `The ${label} disappears from daily views. Its history is kept, and you can restore it.`,
        `Archive ${label}`,
      ))
    )
      return;
    collection.archive(row.id).subscribe({
      next: () => {
        this.feedback.success(`${row.name} archived`);
        this.view.reload();
      },
      error: (e) => this.feedback.error(messageOf(e)),
    });
  }

  protected restore<T extends { id: number; name: string }>(collection: Collection<T>, row: T): void {
    collection.restore(row.id).subscribe({
      next: () => {
        this.feedback.success(`${row.name} restored`);
        this.view.reload();
      },
      error: (e) => this.feedback.error(messageOf(e)),
    });
  }
}
