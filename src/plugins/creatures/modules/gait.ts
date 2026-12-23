import type { Random } from '#engine';
import type { Ground } from '../creature/ground.ts';
import { clamp, lerp, saturate, smoothstep } from '../math/scalar.ts';
import { rotate, type Vec3, vec3, yawRotation, quat, type Quat } from '../math/vector.ts';
import type { GaitConfig } from './gaitSchema.ts';

/** 怪物整体这一步怎么动，由位移模块给出。 */
export interface RootMotion {
  readonly position: Readonly<Vec3>;
  readonly rotation: Readonly<Quat>;
  readonly velocity: Readonly<Vec3>;
  /** 弧度/秒，绕竖轴。 */
  readonly yawRate: number;
}

export interface FootOptions {
  readonly id: string;
  /** 静止时脚的位置，模型空间。 */
  readonly rest: Readonly<Vec3>;
  readonly phase: number;
  /** 跟着身体的哪一节走；不写就跟着整只怪。这时 rest 是相对那一节的。 */
  readonly carrier?: RootMotion;
}

export interface Footfall {
  readonly foot: string;
  readonly position: Vec3;
  /** 0–1，按速度和抬脚高度给，用来定震动和水花大小。 */
  readonly strength: number;
}

interface Swing {
  elapsed: number;
  readonly duration: number;
  readonly from: Vec3;
  readonly to: Vec3;
  readonly lift: number;
  readonly scatter: Vec3;
}

export interface Foot {
  readonly id: string;
  /** 脚尖的世界位置。踩着地时一毫米都不动。 */
  readonly position: Vec3;
  readonly rest: Readonly<Vec3>;
  phase: number;
  readonly carrier: RootMotion | undefined;
  swing: Swing | undefined;
  /** 准备抬起、重心正在挪开：0 还吃着劲，1 已经卸空。 */
  unloading: number;
  /** 离地悬着，由动作控制，不归步态管。 */
  airborne: boolean;
}

const MOVING_SPEED = 0.05;
/** 迈步过了这个比例就不再修正落点，否则落地前脚会在地面上横着找位置。 */
const COMMIT = 0.7;
/** 抬脚占整步的比例，剩下的时间是落下。 */
const RAISE = 0.4;
/** 原地挪步用的时间相对慢走时一步的比例。 */
const SETTLE_PACE = 0.85;

/**
 * 多足步态。踩地的脚钉在世界坐标上；到了自己的相位，或者被身体拖得太远，才抬起来迈到下一个落点。
 * 停下和原地转身时没有节拍，谁偏得最多谁先挪。
 */
export class Gait {
  readonly feet: readonly Foot[];
  private readonly config: GaitConfig;
  private readonly random: Random;
  private readonly radius: number;
  private phase: number;

  constructor(feet: readonly FootOptions[], config: GaitConfig, random: Random) {
    this.config = config;
    this.random = random;
    this.phase = random.next();
    this.radius = Math.max(...feet.map(({ rest }) => Math.hypot(rest[0], rest[2])));
    this.feet = feet.map(({ id, rest, phase, carrier }) => ({
      id,
      rest,
      // 每只的腿序稍有出入，两只同种的怪不会迈同样的步子。
      phase: phase + random.range(-0.5, 0.5) * config.jitter.time * 0.4,
      position: [...rest],
      carrier,
      swing: undefined,
      unloading: 0,
      airborne: false,
    }));
  }

  /** 把所有脚直接放到该站的位置。 */
  reset(root: RootMotion, spread: number, ground: Ground): void {
    for (const foot of this.feet) {
      foot.swing = undefined;
      foot.unloading = 0;
      foot.airborne = false;
      vec3.copy(ground.project(this.restPoint(foot, root, spread, 0)).position, foot.position);
    }
  }

  /** 掉头往回走：原来最后迈的腿变成最先迈的。 */
  reverse(): void {
    for (const foot of this.feet) foot.phase = 1 - foot.phase;
  }

  /** 够不着了，松开重新迈。 */
  release(foot: Foot): void {
    this.startSwing(foot, this.config.period[0] * (1 - this.config.duty[0]) * SETTLE_PACE);
  }

  /** 离地的脚重新找地方踩。 */
  land(foot: Foot): void {
    foot.airborne = false;
    this.startSwing(foot, this.config.period[0] * 0.25);
  }

  /** locked 时不再起脚，已经在迈的照常落下。 */
  update(root: RootMotion, spread: number, ground: Ground, dt: number, locked = false): Footfall[] {
    const speed = Math.hypot(root.velocity[0], root.velocity[2]) + Math.abs(root.yawRate) * this.radius;
    const effort = saturate(speed / this.config.topSpeed);
    const { stride = Infinity } = this.config;
    const period = Math.min(lerp(...this.config.period, effort), stride / speed);
    const duty = lerp(...this.config.duty, effort);
    const moving = speed > MOVING_SPEED;
    if (moving) this.phase = (this.phase + dt / period) % 1;
    if (locked) for (const foot of this.feet) foot.unloading = 0;
    else if (moving) {
      this.startScheduled(root, spread, ground, period, duty);
    } else {
      this.startSettling(root, spread, ground, dt);
    }
    const stance = moving ? period * duty : 0;
    return this.feet.flatMap((foot) =>
      foot.swing ? this.advance(foot, foot.swing, { root, spread, ground, stance, effort, dt }) : [],
    );
  }

  private startScheduled(
    root: RootMotion,
    spread: number,
    ground: Ground,
    period: number,
    duty: number,
  ): void {
    const swingShare = 1 - duty;
    for (const foot of this.feet) {
      if (foot.swing || foot.airborne) continue;
      const progress = (this.phase + foot.phase + 1) % 1;
      const drag = this.drag(foot, root, spread, ground);
      const due = progress < swingShare * 0.5 && drag > this.config.settle * 0.5;
      foot.unloading = saturate(1 - ((1 - progress) * period) / (this.config.anticipate || Infinity));
      const overstretched = drag > this.config.stretch * spread && this.canLift();
      if (due || overstretched) this.startSwing(foot, period * swingShare);
    }
  }

  private startSettling(root: RootMotion, spread: number, ground: Ground, dt: number): void {
    if (!this.canLift()) return;
    let worst: Foot | undefined;
    let worstDrag = this.config.settle;
    for (const foot of this.feet) {
      if (foot.swing || foot.airborne) continue;
      const drag = this.drag(foot, root, spread, ground);
      if (drag <= worstDrag) continue;
      worst = foot;
      worstDrag = drag;
    }
    // 已经在卸重心的先迈完，不中途换腿。
    const next = this.feet.find((foot) => foot.unloading > 0 && !foot.swing && !foot.airborne) ?? worst;
    if (!next) return;
    next.unloading += dt / (this.config.anticipate || dt);
    if (next.unloading >= 1) {
      this.startSwing(next, this.config.period[0] * (1 - this.config.duty[0]) * SETTLE_PACE);
    }
  }

  /** 至少留一半的脚踩着地。 */
  private canLift(): boolean {
    const lifted = this.feet.filter(({ swing, airborne }) => swing !== undefined || airborne).length;
    return lifted < Math.floor(this.feet.length / 2);
  }

  private drag(foot: Foot, root: RootMotion, spread: number, ground: Ground): number {
    return vec3.distance(foot.position, ground.project(this.restPoint(foot, root, spread, 0)).position);
  }

  private startSwing(foot: Foot, duration: number): void {
    const { time, place } = this.config.jitter;
    foot.unloading = 0;
    foot.swing = {
      elapsed: 0,
      duration: duration * (1 + this.random.range(-time, time)),
      from: [...foot.position],
      to: [...foot.position],
      lift: 1 + this.random.range(-time, time),
      scatter: [this.random.range(-place, place), 0, this.random.range(-place, place)],
    };
  }

  private advance(
    foot: Foot,
    swing: Swing,
    step: { root: RootMotion; spread: number; ground: Ground; stance: number; effort: number; dt: number },
  ): Footfall[] {
    swing.elapsed += step.dt;
    const t = saturate(swing.elapsed / swing.duration);
    if (t < COMMIT || vec3.equals(swing.from, swing.to)) {
      // 落点取着地期的正中：脚先伸到身前，身体从上面走过去，再留在身后。
      const lead = swing.duration - swing.elapsed + step.stance / 2;
      const target = vec3.add(this.restPoint(foot, step.root, step.spread, lead), swing.scatter);
      vec3.copy(step.ground.project(target).position, swing.to);
    }
    if (t >= 1) {
      vec3.copy(swing.to, foot.position);
      foot.swing = undefined;
      const strength = clamp(0.35 + 0.65 * step.effort, 0, 1) * swing.lift;
      return [{ foot: foot.id, position: [...foot.position], strength: Math.min(1, strength) }];
    }
    this.place(foot, swing, t, lerp(...this.config.lift, step.effort) * swing.lift);
    return [];
  }

  /** 脚先提起来，再往前送，最后直着扎下去。 */
  private place(foot: Foot, swing: Swing, t: number, lift: number): void {
    vec3.lerp(swing.from, swing.to, smoothstep((t - 0.05) / 0.85), foot.position);
    const raise = t < RAISE ? smoothstep(t / RAISE) : 1 - ((t - RAISE) / (1 - RAISE)) ** 2.5;
    // 跨台阶时从高的那头算抬脚高度，脚不会穿过台阶沿。
    const step = Math.abs(swing.to[1] - swing.from[1]) * 0.5;
    foot.position[1] += (lift + step) * raise;
  }

  /** ahead 秒之后脚该站的地方（没有投到地面）。 */
  private restPoint(foot: Foot, body: RootMotion, spread: number, ahead: number): Vec3 {
    const root = foot.carrier ?? body;
    const turned = quat.mul(yawRotation(root.yawRate * ahead), root.rotation as Quat);
    const offset = rotate([foot.rest[0] * spread, 0, foot.rest[2] * spread], turned);
    return vec3.addScaled(vec3.add(root.position as Vec3, offset), root.velocity as Vec3, ahead);
  }
}
