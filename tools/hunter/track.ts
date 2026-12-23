import { FIXED_STEP, Random } from '#engine';
import { FLAT_GROUND, type Vec3 } from '../../src/plugins/creatures/kit.ts';
import { Figure, type Footing } from '../../src/plugins/hunter/body/figure.ts';
import type { HunterDefinition } from '../../src/plugins/hunter/definition.ts';
import type { HunterState } from '../../src/plugins/hunter/hunterState.ts';
import type { Footfall } from '../../src/plugins/hunter/stride/stride.ts';

/** 某一刻起按这样来，直到下一条。 */
export interface Cue {
  readonly at: number;
  /** 往哪走，人自己的方向：左、前，米/秒。 */
  readonly walk?: readonly [number, number];
  /** 身体朝向，度。 */
  readonly yaw?: number;
  /** 出一招。 */
  readonly action?: string;
  readonly state?: Partial<Pick<HunterState, 'posture' | 'wet' | 'tired' | 'focus' | 'aimPitch' | 'hookOut'>>;
  /** 挨一下：力往哪推、多重。 */
  readonly hit?: readonly [Vec3, number];
}

/** 不带引擎和玩法的跑道：照剧本喂状态，动作自带的位移按动作表走。看动作和写测试都用它。 */
export class Track {
  readonly body: Figure;
  time = 0;
  state: HunterState;
  footfalls: readonly Footfall[] = [];
  private readonly cues: Cue[];
  private readonly ground: Footing;
  private walk: readonly [number, number] = [0, 0];
  private serial = 0;

  constructor(definition: HunterDefinition, cues: readonly Cue[], ground: Footing = FLAT_GROUND) {
    this.body = new Figure(definition, new Random(7));
    this.cues = [...cues];
    this.ground = ground;
    this.state = {
      position: ground.project([0, 0, 0]).position,
      yaw: 0,
      velocity: [0, 0, 0],
      action: undefined,
      posture: 'free',
      wet: 0,
      tired: 0,
      focus: undefined,
      aimPitch: 0,
      hookOut: false,
      handles: {},
    };
  }

  step(): void {
    while (this.cues.length > 0 && this.cues[0].at <= this.time + 1e-6) this.follow(this.cues.shift()!);
    const { actions } = this.body.definition;
    const action = this.playOn(this.state.action);
    const spec = action && actions[action.name];
    const own = spec?.move.find(({ from, to }) => action!.time >= from && action!.time < to)?.speed ?? 0;
    const free = !spec || spec.upper || action!.time >= (spec.cancel ?? spec.duration);
    const [side, forward] = free ? this.walk : [0, 0];
    const { yaw } = this.state;
    const along = forward + own;
    const wanted = [
      Math.cos(yaw) * side + Math.sin(yaw) * along,
      0,
      -Math.sin(yaw) * side + Math.cos(yaw) * along,
    ];
    // 玩法的加速很快，但不是一步到位。
    const velocity = this.state.velocity.map((value, i) => value + (wanted[i] - value) * 0.25);
    const [x, y, z] = this.state.position;
    const next = [x + velocity[0] * FIXED_STEP, y, z + velocity[2] * FIXED_STEP];
    this.state = { ...this.state, action, velocity, position: this.ground.project(next).position };
    this.footfalls = this.body.step(this.state, this.ground, FIXED_STEP);
    this.time += FIXED_STEP;
  }

  private playOn(action: HunterState['action']): HunterState['action'] {
    if (!action) return undefined;
    const { duration, loop } = this.body.definition.actions[action.name];
    const time = action.time + FIXED_STEP;
    // 倒下以后停在最后一帧，等下一个动作。
    const isHeld = loop || action.name === 'knockdown';
    if (time > duration && !isHeld) return undefined;
    return { ...action, time: loop ? time % duration : Math.min(time, duration) };
  }

  run(seconds: number, each?: () => void): void {
    for (let left = seconds; left > FIXED_STEP / 2; left -= FIXED_STEP) {
      this.step();
      each?.();
    }
  }

  private follow({ walk, yaw, action, state, hit }: Cue): void {
    if (walk) this.walk = walk;
    if (yaw !== undefined) this.state = { ...this.state, yaw: (yaw * Math.PI) / 180 };
    if (action) this.state = { ...this.state, action: { name: action, time: 0, serial: ++this.serial } };
    if (state) this.state = { ...this.state, ...state };
    if (hit) this.body.hit(...hit);
  }
}
