import type { GameState, Position } from '#game';
import { element } from '../element.ts';
import { setHidden, setText, svg, whenChanged } from './draw.ts';

const DEGREES = 180 / Math.PI;
/** 箭头每次转这么多度，转镜头时不用每帧都写。 */
const TURN_STEP = 4;
/** 走到跟前就不指了，米。 */
const ARRIVED = 4;

/** 从镜头看，target 那边在哪个方向，弧度：0 正前方，往右为正。 */
export function bearing(forward: Position, toward: Position): number {
  const [fx, , fz] = forward;
  const [x, , z] = toward;
  return Math.atan2(z * fx - x * fz, x * fx + z * fz);
}

/** 目标那行后面的小箭头：往哪走，还有多远。 */
export class Waymark {
  readonly root: HTMLElement;
  private readonly hide;
  private readonly distance;
  private readonly turn;

  constructor() {
    const arrow = svg('path', { d: 'M0 -9 L6.5 7 L0 3.5 L-6.5 7 Z' });
    const distance = element('output');
    this.root = element('span', { className: 'waymark' }, [
      svg('svg', { viewBox: '-10 -10 20 20', 'aria-hidden': 'true' }, [arrow]),
      distance,
    ]);
    this.hide = setHidden(this.root);
    this.distance = setText(distance);
    this.turn = whenChanged((degrees: number) => arrow.setAttribute('transform', `rotate(${degrees})`));
  }

  update({ waypoint, hunter, camera }: GameState): void {
    const toward: Position | undefined = waypoint && [
      waypoint[0] - hunter.position[0],
      0,
      waypoint[2] - hunter.position[2],
    ];
    const distance = toward ? Math.hypot(toward[0], toward[2]) : 0;
    this.hide(distance < ARRIVED);
    if (!toward || distance < ARRIVED) return;
    this.distance(`${Math.round(distance)} 米`);
    this.turn(Math.round((bearing(camera.forward, toward) * DEGREES) / TURN_STEP) * TURN_STEP);
  }
}
