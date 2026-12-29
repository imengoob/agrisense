import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { moistureState } from '../core/labels';

/**
 * A soil core sample: how far moisture reaches in the column, against the optimal band of the crop. The scale
 * follows the crop, so that the band sits at the same place for every zone and columns compare at a glance.
 */
@Component({
  selector: 'app-soil-core',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'img', '[attr.aria-label]': 'label()', '[class]': 'state()' },
  template: `
    <div class="core">
      <div class="water" [style.height.%]="level()"></div>
      @if (bandTop() !== null) {
        <div class="band" [style.bottom.%]="bandBottom()" [style.height.%]="bandTop()! - bandBottom()!"></div>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      width: 3rem;
      height: var(--core-height, 9.5rem);
    }
    .core {
      position: relative;
      height: 100%;
      overflow: hidden;
      background-color: var(--accent);
      background-image:
        radial-gradient(rgb(5 46 22 / 0.22) 1px, transparent 1.4px),
        radial-gradient(rgb(255 255 255 / 0.4) 1px, transparent 1.4px);
      background-position:
        0 0,
        4px 5px;
      background-size:
        9px 11px,
        13px 9px;
      border-radius: 3px 3px 12px 12px;
    }
    .water {
      position: absolute;
      inset: auto 0 0;
      background: color-mix(in srgb, var(--primary) 86%, transparent);
      border-top: 3px solid var(--secondary);
      transition: height 700ms ease-out;
    }
    .band {
      position: absolute;
      inset-inline: 0;
      border-block: 2px dashed #fff;
    }
    :host(.dry) .water {
      background: color-mix(in srgb, var(--dark) 62%, transparent);
      border-top-color: var(--critical);
    }
    :host(.unknown) .core {
      filter: grayscale(1);
      opacity: 0.45;
    }
  `,
})
export class SoilCore {
  readonly value = input.required<number | null>();
  readonly min = input<number | null>(null);
  readonly max = input<number | null>(null);

  private readonly scale = computed(() => (this.max() === null ? 100 : Math.min(100, this.max()! * 1.35)));
  protected readonly state = computed(() => moistureState(this.value(), this.min(), this.max()));
  protected readonly level = computed(() => Math.min(100, ((this.value() ?? 0) / this.scale()) * 100));
  protected readonly bandBottom = computed(() =>
    this.min() === null ? null : (this.min()! / this.scale()) * 100,
  );
  protected readonly bandTop = computed(() =>
    this.max() === null ? null : (this.max()! / this.scale()) * 100,
  );
  protected readonly label = computed(() =>
    this.value() === null
      ? 'Soil moisture: no current reading'
      : `Soil moisture ${this.value()} %${this.min() === null ? '' : `, optimal between ${this.min()} and ${this.max()} %`}`,
  );
}
