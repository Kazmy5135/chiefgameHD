import type { SkyState } from '#game';
import { element } from '../element.ts';
import { setClass, setText, svg, whenChanged } from './draw.ts';
import type { UiText } from './text.ts';

/** 指针从左下转到右下，度，0 朝上。 */
const SWEEP = 132;
/** 晴天走完这么多就进红格。 */
const RED_FROM = 0.8;
/** 雨前几秒开始预警，和天气配置里的一样；红格就占这么长。 */
const WARNING_SECONDS = 5;
const MAJOR_TICKS = 10;
const TICKS = MAJOR_TICKS * 5;
const DEGREE = Math.PI / 180;

/** 指针指在哪，0 到 1：晴天压力往上攒，预警那几秒扫过红格；下雨时一路泄下来。 */
export function pressureOf({ stage, rainIn, clearIn, duration }: SkyState): number {
  if (stage === 'rain') return clamp(clearIn / duration);
  if (stage === 'warning') return 1 - clamp(rainIn / WARNING_SECONDS) * (1 - RED_FROM);
  return RED_FROM * (1 - clamp((rainIn - WARNING_SECONDS) / (duration - WARNING_SECONDS)));
}

const clamp = (share: number): number => Math.min(Math.max(share, 0), 1);

/** 天气压力表。平时小，快下雨的几秒放大、抖起来。 */
export class WeatherGauge {
  readonly root: HTMLElement;
  private readonly text: UiText['weather'];
  private readonly needle = svg('g', { class: 'needle' }, [
    svg('path', { d: 'M-3 22 L-1.6 -70 L0 -78 L1.6 -70 L3 22 Z' }),
    svg('circle', { r: 8 }),
  ]);
  private readonly turn = whenChanged((degrees: number) =>
    this.needle.setAttribute('transform', `rotate(${degrees})`),
  );
  private readonly seconds;
  private readonly caption;
  private readonly order;
  private readonly isWarning;
  private readonly isExposed;

  constructor(text: UiText['weather']) {
    this.text = text;
    const seconds = element('output', { className: 'seconds' });
    const caption = element('span', { className: 'caption-line' });
    const order = element('strong');
    const dial = svg('svg', { viewBox: '-100 -100 200 200', 'aria-hidden': 'true' }, [
      ...face(),
      this.needle,
    ]);
    this.root = element('div', { className: 'gauge' }, [
      element('div', { className: 'dial' }, [dial, element('div', { className: 'reading' }, [seconds])]),
      caption,
      order,
    ]);
    this.seconds = setText(seconds);
    this.caption = setText(caption);
    this.order = setText(order);
    this.isWarning = setClass(this.root, 'warning');
    this.isExposed = setClass(this.root, 'exposed');
  }

  /** isQuiet 时只走指针，不催人躲雨：别处正叫他往上冲。 */
  update(sky: SkyState, isSheltered: boolean, isQuiet: boolean): void {
    const isRaining = sky.stage === 'rain';
    const isUrgent = sky.stage !== 'clear' && !isQuiet;
    // 半度一格，平时一秒改不了几次
    this.turn(Math.round((pressureOf(sky) * 2 - 1) * SWEEP * 2) / 2);
    this.seconds(String(Math.ceil(isRaining ? sky.clearIn : sky.rainIn)));
    this.caption(isRaining ? this.text.raining : this.text.dry);
    this.order(isUrgent ? this.text[isSheltered ? 'sheltered' : 'exposed'] : '');
    this.isWarning(sky.stage === 'warning' && !isQuiet);
    this.isExposed(isUrgent && !isSheltered);
  }
}

/** 表壳、表盘、刻度。不会动，只画一次。 */
function face(): SVGElement[] {
  const ticks = Array.from({ length: TICKS + 1 }, (_, i) => {
    const isMajor = i % (TICKS / MAJOR_TICKS) === 0;
    const angle = (i / TICKS) * 2 * SWEEP - SWEEP;
    const isRed = i / TICKS >= RED_FROM;
    return svg('line', {
      class: isRed ? 'tick red' : 'tick',
      y1: -80,
      y2: isMajor ? -68 : -74,
      'stroke-width': isMajor ? 2.6 : 1.2,
      transform: `rotate(${angle})`,
    });
  });
  const screws = [45, 135, 225, 315].map((angle) =>
    svg('g', { transform: `rotate(${angle}) translate(0 -92.5)` }, [
      svg('circle', { r: 3.4, class: 'screw' }),
      svg('path', { d: 'M-2.4 -1.2 L2.4 1.2', class: 'slot' }),
    ]),
  );
  return [
    svg('defs', {}, [
      gradient('linearGradient', 'brass', { x1: 0.15, y1: 0, x2: 0.8, y2: 1 }, [
        [0, '#b3935a'],
        [0.3, '#7a5e30'],
        [0.55, '#4b381b'],
        [0.8, '#816637'],
        [1, '#33260f'],
      ]),
      gradient('radialGradient', 'enamel', { cx: 0.42, cy: 0.36, r: 0.72 }, [
        [0, '#cbb98f'],
        [0.6, '#a8956c'],
        [1, '#5c4a2c'],
      ]),
      svg('radialGradient', { id: 'stain' }, [
        svg('stop', { offset: 0, 'stop-color': '#4f3515', 'stop-opacity': 0.42 }),
        svg('stop', { offset: 1, 'stop-color': '#4f3515', 'stop-opacity': 0 }),
      ]),
    ]),
    svg('circle', { r: 99, fill: '#140e08' }),
    svg('circle', { r: 97, fill: 'url(#brass)' }),
    svg('circle', { r: 88, fill: '#1c130a' }),
    svg('circle', { r: 86, fill: 'url(#enamel)' }),
    // 老表盘上的水渍
    svg('ellipse', { cx: -30, cy: 44, rx: 52, ry: 34, class: 'stain' }),
    svg('ellipse', { cx: 40, cy: -38, rx: 34, ry: 44, class: 'stain' }),
    svg('path', { d: arc(74, RED_FROM * 2 * SWEEP - SWEEP, SWEEP), class: 'red-zone' }),
    ...ticks,
    ...screws,
  ];
}

function gradient(
  tag: string,
  id: string,
  shape: Readonly<Record<string, number>>,
  stops: readonly (readonly [number, string])[],
): SVGElement {
  return svg(
    tag,
    { id, ...shape },
    stops.map(([offset, color]) => svg('stop', { offset, 'stop-color': color })),
  );
}

function arc(radius: number, from: number, to: number): string {
  const [x1, y1, x2, y2] = [from, to].flatMap((angle) => [
    (Math.sin(angle * DEGREE) * radius).toFixed(2),
    (-Math.cos(angle * DEGREE) * radius).toFixed(2),
  ]);
  return `M${x1} ${y1} A${radius} ${radius} 0 0 1 ${x2} ${y2}`;
}
