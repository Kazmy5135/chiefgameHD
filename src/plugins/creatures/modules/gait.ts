import type { Random } from '#engine';
import type { Ground } from '../creature/ground.ts';
import { keepOut } from '../creature/obstacles.ts';
import type { Surroundings } from '../creature/surroundings.ts';
import { clamp, lerp, saturate } from '../math/scalar.ts';
import { horizontalDistance, quat, type Quat, rotate, type Vec3, vec3, yawRotation } from '../math/vector.ts';
import type { GaitConfig } from './gaitSchema.ts';
import {
  besideLedge,
  clearTime,
  type Crossing,
  edgeTime,
  LEDGE,
  surveySwing,
  swingPoint,
} from './swingPath.ts';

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
  duration: number;
  readonly from: Vec3;
  readonly to: Vec3;
  /** 路上的台沿，起脚那一步看好。 */
  crossing: Crossing;
  /** 眼下要过的地面多高：台沿上方算台沿，往下放了算落点。 */
  level: number;
  /** 在台沿前等脚提够，已经等了多久。 */
  waited: number;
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
  /** 上一步脚离要去的高度还差多少，米：正的是提不到，负的是放不到。 */
  short: number;
}

const MOVING_SPEED = 0.05;
/** 迈步过了这个比例就不再修正落点，否则落地前脚会在地面上横着找位置。 */
const COMMIT = 0.7;
/** 原地挪步用的时间相对慢走时一步的比例。 */
const SETTLE_PACE = 0.85;
/** 上下台阶时每高一米多花这一步的几成时间。 */
const CLIMB_TIME = 1.1;
/** 看几秒以后脚要站的地方，身体先往那个高度起几成。 */
const LOOK_AHEAD = 0.6;
const REACHING = 0.3;
/** 迈着的脚要踩的高度算几成重量。 */
const REACHING_LOAD = 0.5;
/** 迈着的脚提不到、放不到要去的高度时，身体往上撑、往下蹲：每秒补差的几倍；用不着了每秒松掉几成。 */
const HEAVE = 8;
const HEAVE_RELEASE = 2.5;
/** 脚比前面的台面低这么多就过不去，米；等身体撑起来最多这么久，等身体蹲下去最多这么久，秒。 */
const BLOCKED = 0.02;
const PATIENCE = 2;
const DANGLING = 0.25;
/** 身子还在台面上方时，最多蹲到比台面低多少，米；再低髋就比脚低，腿弯不过来。 */
const SQUAT = 0.25;
/** 落地时离落点还有这么远，说明腿不够长，米。 */
const MISSED = 0.1;
/** 脚离柱子和墙至少这么远，米。 */
export const FOOT = 0.1;
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const mean = (values: readonly number[]): number => sum(values) / values.length;

/** 落脚的地方：地面，和踩不进去的柱子、墙。 */
export type Terrain = Required<Pick<Surroundings, 'ground' | 'solids'>>;

/** 脚底下的情形。 */
export interface Footing {
  /** 踩着的地方平均多高，世界坐标。 */
  readonly height: number;
  /** 最高和最低的脚差多少，米。 */
  readonly step: number;
}

/**
 * 多足步态。踩地的脚钉在世界坐标上；到了自己的相位，或者被身体拖得太远，才抬起来迈到下一个落点。
 * 停下和原地转身时没有节拍，谁偏得最多谁先挪。
 */
export class Gait {
  readonly feet: readonly Foot[];
  private readonly config: GaitConfig;
  private readonly random: Random;
  /** 最远的脚站在离中心多远，米。 */
  readonly radius: number;
  private phase: number;
  /** 脚平均踩得多高。 */
  private support = 0;
  /** 为了让脚提过台沿、放到台下，身体多撑起来（负的是蹲下去）多少，米。 */
  private heave = 0;
  /** 踩着的腿已经伸直了，身体再撑脚就要离地。 */
  strained = false;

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
      short: 0,
    }));
  }

  /** 把所有脚直接放到该站的位置。 */
  reset(root: RootMotion, spread: number, ground: Ground): void {
    this.support = root.position[1];
    this.heave = 0;
    for (const foot of this.feet) {
      foot.swing = undefined;
      foot.short = 0;
      foot.unloading = 0;
      foot.airborne = false;
      vec3.copy(ground.project(this.restPoint(foot, root, spread, 0)).position, foot.position);
    }
    this.support = mean(this.feet.map(({ position }) => position[1]));
  }

  /** 身体由踩着的脚撑着；前面要上台阶，身体先起来一些，要下台阶先蹲一些。全都悬着就没有。 */
  footing(root: RootMotion, spread: number, ground: Ground, dt: number): Footing | undefined {
    const grounded = this.feet.filter(({ airborne }) => !airborne);
    if (grounded.length === 0) {
      this.support = root.position[1];
      this.heave = 0;
      return undefined;
    }
    const heights = grounded.map(({ swing, position }) => swing?.level ?? position[1]);
    const load = grounded.map(({ swing }) => (swing ? REACHING_LOAD : 1));
    this.support = sum(heights.map((height, i) => height * load[i])) / sum(load);
    const expected = mean(
      grounded.map((foot) => ground.project(this.restPoint(foot, root, spread, LOOK_AHEAD)).position[1]),
    );
    const short = grounded.map((foot) => (foot.swing ? foot.short : 0));
    const up = this.strained ? 0 : Math.max(0, ...short);
    // 有脚正在台沿上方就先顾它，等它过去了再蹲。
    const crossing = grounded.some(({ swing }) => swing && swing.level > swing.to[1]);
    const lift = up || (crossing ? 0 : Math.min(0, ...short));
    if (lift === 0) this.heave *= 1 - saturate(HEAVE_RELEASE * dt);
    else this.heave += lift * HEAVE * dt;
    const [low, high] = [Math.min(...heights), Math.max(...heights)];
    const level = clamp(lerp(this.support, expected, REACHING), low, high);
    this.heave = clamp(this.heave, low - level, high - level);
    const [x, , z] = root.position;
    const under = ground.project([x, Math.max(root.position[1], this.support), z]).position[1];
    const height = Math.max(level + this.heave, Math.min(under - SQUAT, high));
    return { height, step: high - low };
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
  update(root: RootMotion, spread: number, terrain: Terrain, dt: number, locked = false): Footfall[] {
    const { ground } = terrain;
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
      foot.swing ? this.advance(foot, foot.swing, { root, spread, ...terrain, stance, effort, dt }) : [],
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
      crossing: { top: foot.position[1], up: undefined, down: undefined },
      level: foot.position[1],
      waited: 0,
      lift: 1 + this.random.range(-time, time),
      scatter: [this.random.range(-place, place), 0, this.random.range(-place, place)],
    };
  }

  private advance(
    foot: Foot,
    swing: Swing,
    step: Terrain & { root: RootMotion; spread: number; stance: number; effort: number; dt: number },
  ): Footfall[] {
    // 落点取着地期的正中：脚先伸到身前，身体从上面走过去，再留在身后。
    const foothold = (): Vec3 => {
      const lead = swing.duration - swing.elapsed + step.stance / 2;
      const target = vec3.add(this.restPoint(foot, step.root, step.spread, lead), swing.scatter);
      keepOut(target, FOOT, step.solids);
      return step.ground.project(target).position;
    };
    if (swing.elapsed === 0) {
      const body = foot.carrier ?? step.root;
      const { top } = surveySwing(swing.from, foothold(), step.ground);
      swing.duration *= 1 + CLIMB_TIME * (top - Math.min(swing.from[1], foothold()[1]));
      const aside = besideLedge(foothold(), body.position, step.ground, this.config.ledge);
      vec3.add(swing.scatter, aside, swing.scatter);
      vec3.copy(foothold(), swing.to);
      swing.crossing = surveySwing(swing.from, swing.to, step.ground);
    } else if (swing.elapsed < COMMIT * swing.duration) {
      const place = foothold();
      // 踩台阶上还是台阶下，起脚时就定了，半路改主意脚会一窜。
      if (Math.abs(place[1] - swing.to[1]) < LEDGE) vec3.copy(place, swing.to);
    }
    const lift = lerp(...this.config.lift, step.effort) * swing.lift;
    const point = this.proceed(foot, swing, lift, step.ground, step.dt);
    keepOut(point, FOOT, step.solids);
    if (swing.elapsed >= swing.duration) {
      // 腿伸不到那么远，就踩在伸得到的地方。
      const missed = horizontalDistance(foot.position, swing.to) > MISSED;
      if (missed) keepOut(foot.position, FOOT, step.solids);
      vec3.copy(missed ? step.ground.project(foot.position).position : swing.to, foot.position);
      foot.swing = undefined;
      const strength = clamp(0.35 + 0.65 * step.effort, 0, 1) * swing.lift;
      return [{ foot: foot.id, position: [...foot.position], strength: Math.min(1, strength) }];
    }
    vec3.copy(point, foot.position);
    return [];
  }

  /**
   * 往下走一点。前面的台面比脚高就停在台沿外面，脚放不到底就悬着，等身体撑起来、蹲下去；
   * 等太久就从这儿重新迈。返回脚这一步该去的地方。
   */
  private proceed(foot: Foot, swing: Swing, lift: number, ground: Ground, dt: number): Vec3 {
    const next = Math.min(swing.elapsed + dt, swing.duration);
    const point = swingPoint(swing, lift, next / swing.duration);
    const high = Math.max(swing.from[1], swing.to[1]);
    const blocked = ground.project([point[0], high, point[2]]).position[1] > foot.position[1] + BLOCKED;
    if (blocked) [point[0], , point[2]] = foot.position;
    swing.level = next < clearTime(swing.crossing) * swing.duration ? swing.crossing.top : swing.to[1];
    const dangling = next === swing.duration && foot.short < -BLOCKED;
    if (dangling || (blocked && next >= edgeTime(swing.crossing) * swing.duration)) {
      swing.waited += dt;
      if (swing.waited > (dangling ? DANGLING : PATIENCE)) this.release(foot);
    } else swing.elapsed = next;
    return point;
  }

  /** ahead 秒之后脚该站的地方（没有投到地面）。 */
  private restPoint(foot: Foot, body: RootMotion, spread: number, ahead: number): Vec3 {
    const root = foot.carrier ?? body;
    // 身体正蹲着也照脚踩的高度找地方，不然台面会漏掉，踩到台板底下去。
    const level = foot.carrier ? root.position[1] : Math.max(root.position[1], this.support);
    const turned = quat.mul(yawRotation(root.yawRate * ahead), root.rotation as Quat);
    const offset = rotate([foot.rest[0] * spread, 0, foot.rest[2] * spread], turned);
    const point = vec3.addScaled(vec3.add(root.position as Vec3, offset), root.velocity as Vec3, ahead);
    return [point[0], level, point[2]];
  }
}
