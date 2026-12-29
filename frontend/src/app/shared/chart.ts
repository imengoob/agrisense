import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  viewChild,
} from '@angular/core';
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  ChartConfiguration,
  Filler,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';

Chart.register(
  BarController,
  BarElement,
  CategoryScale,
  Filler,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
);
Chart.defaults.font.family = "'Manrope Variable', sans-serif";
Chart.defaults.font.size = 12;
Chart.defaults.color = '#4f5d56';

export interface ChartData {
  labels: string[];
  values: (number | null)[];
  /** Range drawn as a band behind the line. */
  low?: (number | null)[];
  high?: (number | null)[];
  unit: string;
  name: string;
}

/** Responsive single-series chart. Its text alternative summarizes the data for screen readers. */
@Component({
  selector: 'app-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<canvas #canvas role="img" [attr.aria-label]="summary()"></canvas>`,
  styles: `
    :host {
      position: relative;
      display: block;
      width: 100%;
      min-width: 0;
      height: var(--chart-height, 17rem);
    }
  `,
})
export class ChartView {
  readonly data = input.required<ChartData>();
  readonly kind = input<'line' | 'bar'>('line');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private chart?: Chart;

  constructor() {
    const draw = () => {
      const config = this.config();
      if (!this.chart) this.chart = new Chart(this.canvas().nativeElement, config);
      else {
        this.chart.data = config.data;
        this.chart.options = config.options!;
        this.chart.update('none');
      }
    };
    let ready = false;
    afterNextRender(() => {
      ready = true;
      draw();
    });
    effect(() => {
      this.data();
      if (ready) draw();
    });
    inject(DestroyRef).onDestroy(() => this.chart?.destroy());
  }

  protected summary(): string {
    const { name, unit, values, labels } = this.data();
    const known = values.filter((v): v is number => v !== null);
    if (known.length === 0) return `${name}: no data`;
    return `${name} from ${labels[0]} to ${labels.at(-1)}: lowest ${Math.min(...known)} ${unit}, highest ${Math.max(...known)} ${unit}, latest ${known.at(-1)} ${unit}`;
  }

  private config(): ChartConfiguration {
    const { labels, values, low, high, unit, name } = this.data();
    const isLine = this.kind() === 'line';
    const band = {
      borderWidth: 0,
      pointRadius: 0,
      pointHitRadius: 0,
      backgroundColor: 'rgb(34 197 94 / 0.22)',
      tension: 0.25,
    };
    return {
      type: this.kind(),
      data: {
        labels,
        datasets: [
          {
            label: name,
            data: values,
            borderColor: '#166534',
            backgroundColor: '#166534',
            borderWidth: isLine ? 2 : 0,
            pointRadius: 0,
            pointHoverRadius: 4,
            tension: 0.25,
            borderRadius: 3,
            maxBarThickness: 34,
          },
          ...(isLine && low && high
            ? [
                { ...band, label: 'low', data: low, fill: '+1' },
                { ...band, label: 'high', data: high, fill: false },
              ]
            : []),
        ],
      } as ChartConfiguration['data'],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 24 } },
          y: {
            beginAtZero: !isLine,
            border: { display: false },
            grid: { color: '#d9e2d6' },
            ticks: { maxTicksLimit: 6 },
            title: { display: true, text: unit },
          },
        },
        plugins: {
          tooltip: {
            backgroundColor: '#052e16',
            displayColors: false,
            padding: 10,
            filter: (item) => item.datasetIndex === 0,
            callbacks: {
              label: (item) => {
                const i = item.dataIndex;
                const range = low?.[i] != null && high?.[i] != null ? ` (${low[i]} to ${high[i]})` : '';
                return `${Number(item.raw).toLocaleString('en-US')} ${unit}${range}`;
              },
            },
          },
        },
      },
    };
  }
}
