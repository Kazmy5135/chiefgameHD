import type { HunterState } from '#game';
import { element } from '../element.ts';
import { setClass, svg, whenChanged } from './draw.ts';

/** 冷却那一圈的半径和周长。 */
const RING = 21;
const RING_LENGTH = 2 * Math.PI * RING;
const RING_STEPS = 60;

/** 准星：一个点。钩得到时两边张开钩爪；外面一圈是钩子的冷却，蓄力时是蓄了几成。 */
export class Crosshair {
  readonly root: HTMLElement;
  private readonly ring = svg('circle', { r: RING, class: 'ring', 'stroke-dasharray': RING_LENGTH });
  private readonly sweep = whenChanged((step: number) =>
    this.ring.setAttribute('stroke-dashoffset', ((1 - step / RING_STEPS) * RING_LENGTH).toFixed(1)),
  );
  private readonly canReach;
  private readonly isCooling;
  private readonly isCharging;

  constructor() {
    const claw = 'M-10 -20 C-24 -13 -25 9 -11 17 C-6 19.5 -2.5 15.5 -5 11.5';
    const picture = svg('svg', { viewBox: '-30 -30 60 60', 'aria-hidden': 'true' }, [
      this.ring,
      svg('g', { class: 'claws' }, [
        svg('path', { d: claw, class: 'left' }),
        svg('path', { d: claw, class: 'right', transform: 'scale(-1 1)' }),
      ]),
      svg('circle', { r: 3.2, class: 'dot' }),
    ]);
    this.root = element('div', { className: 'crosshair' }, [picture]);
    this.canReach = setClass(this.root, 'reach');
    this.isCooling = setClass(this.root, 'cooling');
    this.isCharging = setClass(this.root, 'charging');
  }

  update({ hook, charge }: HunterState): void {
    const isCooling = hook.cooldown > 0;
    const isCharging = charge > 0;
    this.isCooling(isCooling);
    this.isCharging(isCharging);
    this.canReach(hook.canReach && !isCooling);
    if (isCharging) this.sweep(Math.round(charge * RING_STEPS));
    else if (isCooling) this.sweep(Math.round((1 - hook.cooldown / hook.cooldownTotal) * RING_STEPS));
  }
}
