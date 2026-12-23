import {
  clamp,
  DEGREES,
  follow,
  type Ground,
  lerp,
  moveTowards,
  type Quat,
  rotate,
  saturate,
  smoothstep,
  unrotate,
  type Vec3,
  vec3,
  wrapAngle,
} from '../../creatures/kit.ts';
import { paceAt, swingPitch } from './pace.ts';
import type { Pace, StrideConfig } from './strideSchema.ts';

/** 身子这一步怎么动。 */
export interface StrideRoot {
  readonly position: Readonly<Vec3>;
  readonly rotation: Readonly<Quat>;
  /** 世界坐标，米/秒。 */
  readonly velocity: Readonly<Vec3>;
  /** 弧度；身子朝哪，和一秒转多少。 */
  readonly yaw: number;
  readonly yawRate: number;
}

/** 这只脚该站的地方，相对人自己：动作能把它挪开。 */
export interface FootWish {
  /** 米，X 是左右、Z 是前后。 */
  readonly rest: Readonly<Vec3>;
  /** 脚尖往外撇，弧度，世界里的转向。 */
  readonly turn: number;
}

export interface Footfall {
  readonly foot: number;
  readonly position: Vec3;
  /** 0–1。 */
  readonly strength: number;
}

interface Swing {
  /** 0 刚离地，1 落地。 */
  progress: number;
  /** 原地挪步用的秒数；走路时进度跟着节拍，没有它。 */
  readonly time: number | undefined;
  /** 走路时这一脚占一圈的几成；离地那一刻就定下，路上忽快忽慢也不会一步跳到终点。 */
  readonly span: number;
  readonly from: Vec3;
  readonly fromYaw: number;
  /** 这一脚要转过多少，弧度。一直累着算，转过半圈也不会突然换个方向。 */
  turn: number;
  readonly fromPitch: number;
  /** 路上最高的台面。 */
  readonly top: number;
  /** 正往哪儿落，世界坐标；人忽然掉头，它也只能追这么快。 */
  goal: Vec3 | undefined;
}

export interface StrideFoot {
  /** 脚掌着地点，世界坐标。踩住时一毫米都不动。 */
  readonly point: Vec3;
  yaw: number;
  /** 正的是抬脚跟，负的是翘脚尖，度。 */
  pitch: number;
  swing: Swing | undefined;
  /** 踩住以后过了这次着地的几成。 */
  planted: number;
  /** 腿量过了：胯再降也够不着，该抬脚了。 */
  strained: boolean;
}

/** 着地后脚掌拍平用掉这次着地的几成；从几成开始抬脚跟。 */
const SLAP = 0.16;
const HEEL_OFF = 0.5;
/** 站住以后脚跟放平有多快，1/秒。 */
const FLATTEN = 14;
/** 迈到这时就认准落点，免得脚在落地前横着找地方。 */
const COMMIT = 0.8;
/** 路上查几处台面。 */
const PROBES = 5;
/** 起步那一脚省掉离地段的几成：身子已经冲出去了，脚要快点跟上。 */
const HURRY = 0.45;
/** 落脚时最多替身子多转这么多，弧度：猛一转身，照当时的转速往前推会推过头。 */
const TURN_AHEAD = 0.35;
/** 迈着的脚俯仰最快多快，度/秒：急停时一步赶着落完，脚也不能甩着翻。 */
const PITCH_RATE = 1500;
/** 落点一秒最多改多远，米。 */
const AIM_RATE = 9;
/** 踩着的脚比平常多落后这么多，就提前离地，米。 */
const LAG = 0.09;
/** 高低差到这么多就算两层，米；楼梯一级不算。 */
const ANOTHER_LEVEL = 0.3;
/** 该踩的地方不在这一层时，往身子底下收到几成，挨个试。 */
const DRAW_IN = [1, 0.75, 0.5, 0.25];
/** 再急的一步也要占一圈的这么多。 */
const MIN_SPAN = 0.14;
/** 踩着的脚最多比身子拧开这么多，再转就踮着脚掌跟着转，弧度。 */
const TWIST = 1.1;
/** 台子到这么高，跨上去时脚跟就不再往后甩，米。 */
const HURDLE = 0.4;
/** 停下来时，迈到一半的脚至少按这个速度的节拍落完，米/秒。 */
const FINISH_SPEED = 0.9;

/**
 * 两条腿的步伐。踩住的脚钉在世界坐标上，落点取着地期的正中：先伸到身前，身子从上面过去，再留在身后。
 * 节拍、步幅全由实际速度推出来；站住时不看节拍，哪只脚偏了挪哪只。
 */
export class Stride {
  readonly feet: readonly [StrideFoot, StrideFoot];
  /** 左脚离地的那一刻是 0，右脚是 0.5。 */
  phase = 0;
  /** 走起来几成：0 站着，1 走着。 */
  moving = 0;
  /** 这一步用的节奏。 */
  pace: Pace;
  private readonly config: StrideConfig;
  private walking = false;

  constructor(config: StrideConfig) {
    this.config = config;
    this.pace = config.paces[0];
    const foot = (): StrideFoot => ({
      point: [0, 0, 0],
      yaw: 0,
      pitch: 0,
      swing: undefined,
      planted: 0,
      strained: false,
    });
    this.feet = [foot(), foot()];
  }

  /** 两只脚直接站到位。 */
  reset(root: StrideRoot, wishes: readonly FootWish[], ground: Ground): void {
    this.walking = false;
    this.moving = 0;
    this.feet.forEach((foot, i) => {
      vec3.copy(this.spot(root, wishes[i], ground, 0), foot.point);
      foot.yaw = root.yaw + wishes[i].turn;
      foot.pitch = 0;
      foot.swing = undefined;
    });
  }

  /** 从别处（悬空时）接过来的脚：从这里迈下去。 */
  release(index: number, point: Readonly<Vec3>, yaw: number, ground: Ground): void {
    const foot = this.feet[index];
    vec3.copy(point as Vec3, foot.point);
    Object.assign(foot, { yaw, pitch: 0 });
    this.lift(foot, this.config.settle.time * 0.6, ground.project(point).position[1]);
  }

  update(root: StrideRoot, wishes: readonly FootWish[], ground: Ground, dt: number): Footfall[] {
    const speed = Math.hypot(root.velocity[0], root.velocity[2]);
    const wasWalking = this.walking;
    this.walking = speed > this.config.idleSpeed;
    this.moving = moveTowards(this.moving, this.walking ? 1 : 0, dt / 0.18);
    this.pace = paceAt(this.config.paces, speed);
    if (this.walking && !wasWalking) this.start(root);
    const finishing = this.feet.some(({ swing }) => swing && swing.time === undefined);
    const { period } = this.walking ? this.pace : paceAt(this.config.paces, FINISH_SPEED);
    const beat = this.walking || finishing ? dt / period : 0;
    this.phase = (this.phase + beat) % 1;
    if (!this.walking) this.settle(root, wishes, ground);
    return this.feet.flatMap((foot, i) => this.advance(foot, i, { root, wish: wishes[i], ground, dt, beat }));
  }

  /** 起步先迈落在后面的那只脚。 */
  private start(root: StrideRoot): void {
    if (this.feet.some(({ swing }) => swing)) return;
    const [left, right] = this.feet.map(({ point }) => vec3.dot(point, root.velocity as Vec3));
    this.phase = (left <= right ? 0 : 0.5) + HURRY * (1 - this.pace.duty);
  }

  private advance(
    foot: StrideFoot,
    index: number,
    step: { root: StrideRoot; wish: FootWish; ground: Ground; dt: number; beat: number },
  ): Footfall[] {
    const { duty } = this.pace;
    const share = 1 - duty;
    let cycle = (this.phase + index * 0.5) % 1;
    if (!foot.swing) {
      const late = this.walking && cycle >= share && this.dragged(foot, step);
      if (late && this.feet.every(({ swing }) => !swing)) {
        // 两只脚都踩着时，节拍拨到这只脚该离地的那一刻，之后照常左右交替。
        this.phase = (index * 0.5) % 1;
        cycle = 0;
      }
      const due = late || (this.walking && cycle < share * 0.5);
      if (due) this.lift(foot, undefined, this.topOnWay(foot, step), (share - cycle + 1) % 1);
      else this.roll(foot, clamp((cycle - share) / duty, 0, 1), step);
    }
    const { swing } = foot;
    if (!swing) return [];
    swing.progress += swing.time === undefined ? step.beat / swing.span : step.dt / swing.time;
    return this.swingFoot(foot, swing, index, step);
  }

  /** 身子突然加速，踩着的脚被甩在身后太远：不等节拍，提前离地。 */
  private dragged(foot: StrideFoot, { root, wish }: { root: StrideRoot; wish: FootWish }): boolean {
    if (isLeft(foot, root)) return true;
    const behind = vec3.sub(this.restPoint(root, wish, 0), foot.point);
    // 走得慢时腿本来就甩不了多远；出招往前冲一段再慢下来，后脚也要收回来。
    const { speed, period, duty } = this.pace;
    const usual = (speed * period * duty) / 2;
    const most = Math.min(this.config.stretch, usual * 1.2 + LAG);
    return Math.hypot(behind[0], behind[2]) > most && vec3.dot(behind, root.velocity as Vec3) > 0;
  }

  /** 踩着的脚：先拍平，过了一半抬脚跟。倒着走时反过来，脚尖先着地。 */
  private roll(
    foot: StrideFoot,
    progress: number,
    { root, wish, dt }: { root: StrideRoot; wish: FootWish; dt: number },
  ): void {
    const twist = wrapAngle(foot.yaw - root.yaw - wish.turn);
    foot.yaw -= twist - clamp(twist, -TWIST, TWIST);
    if (!this.walking) {
      foot.pitch += (0 - foot.pitch) * follow(FLATTEN, dt);
      foot.planted = 1;
      return;
    }
    const forward = this.along(foot.yaw, root.velocity);
    foot.planted = progress;
    const slap = 1 - saturate(progress / SLAP);
    const push = saturate((progress - HEEL_OFF) / (1 - HEEL_OFF)) ** 1.6;
    const goal =
      slap > 0
        ? this.landing(forward) * slap
        : push * this.pace.push * Math.max(0, forward) - push * this.pace.strike * Math.max(0, -forward);
    foot.pitch = slap > 0 ? moveTowards(foot.pitch, goal, 400 * dt) : lerp(foot.pitch, goal, follow(30, dt));
  }

  /** 落地那一刻脚的俯仰。 */
  private landing(forward: number): number {
    return forward >= 0 ? -this.pace.strike * forward : -this.pace.push * 0.5 * forward;
  }

  private swingFoot(
    foot: StrideFoot,
    swing: Swing,
    index: number,
    { root, wish, ground, dt }: { root: StrideRoot; wish: FootWish; ground: Ground; dt: number },
  ): Footfall[] {
    const t = Math.min(1, swing.progress);
    const { period, duty } = this.pace;
    const scheduled = swing.time === undefined && this.walking;
    const left = (1 - t) * (swing.time ?? period * swing.span);
    const ahead = scheduled ? left + (period * duty) / 2 : left;
    const target = aimAt(swing, this.spot(root, wish, ground, ahead), AIM_RATE * dt);
    const goalYaw = root.yaw + clamp(root.yawRate * left, -TURN_AHEAD, TURN_AHEAD) + wish.turn;
    const forward = scheduled ? this.along(goalYaw, root.velocity) : 0;
    // 越接近落地越不许横着改主意：剩下的路按比例走完，落点自然连续。
    const eased = smoothstep(t);
    const lift = scheduled ? this.pace.lift : this.config.settle.lift;
    const top = Math.max(swing.top, target[1]);
    const arc = 4 * t * (1 - t);
    const [x, , z] = vec3.lerp(swing.from, target, eased);
    const straight = lerp(swing.from[1], target[1], smoothstep(clamp(t / COMMIT, 0, 1)));
    const climb = Math.max(0, top - Math.min(swing.from[1], target[1]) - 0.02);
    vec3.copy([x, straight + arc * (lift + Math.min(climb, this.config.clearance)), z], foot.point);
    swing.turn += wrapAngle(goalYaw - swing.fromYaw - swing.turn);
    foot.yaw = swing.fromYaw + swing.turn * eased;
    const pitch = swingPitch(t, {
      from: swing.fromPitch,
      kick: scheduled ? this.pace.kick * Math.max(0, forward) * (1 - saturate(climb / HURDLE) * 0.8) : 12,
      to: scheduled ? this.landing(forward) : 0,
    });
    foot.pitch = moveTowards(foot.pitch, pitch, PITCH_RATE * dt);
    if (t < 1) return [];
    vec3.copy(target, foot.point);
    foot.swing = undefined;
    foot.planted = 0;
    const speed = Math.hypot(root.velocity[0], root.velocity[2]);
    const fastest = this.config.paces.at(-1)!.speed;
    return [{ foot: index, position: [...target], strength: saturate(0.3 + (0.7 * speed) / fastest) }];
  }

  private lift(foot: StrideFoot, time: number | undefined, top: number, span = 1): void {
    foot.swing = {
      progress: 0,
      time,
      span: Math.max(MIN_SPAN, span),
      from: [...foot.point],
      fromYaw: foot.yaw,
      turn: 0,
      fromPitch: foot.pitch,
      top,
      goal: undefined,
    };
  }

  /** 站着时一次只挪一只，先挪偏得多的。 */
  private settle(root: StrideRoot, wishes: readonly FootWish[], ground: Ground): void {
    if (this.feet.some(({ swing }) => swing)) return;
    const { distance, angle, time } = this.config.settle;
    const off = this.feet.map((foot, i) => {
      const goal = this.spot(root, wishes[i], ground, 0);
      const away = Math.hypot(goal[0] - foot.point[0], goal[2] - foot.point[2]);
      const turned = Math.abs(wrapAngle(root.yaw + wishes[i].turn - foot.yaw)) / DEGREES;
      return Math.max(away / distance, turned / angle, isLeft(foot, root) ? 2 : 0);
    });
    const worst = off[0] >= off[1] ? 0 : 1;
    if (off[worst] < 1) return;
    const foot = this.feet[worst];
    this.lift(foot, time, ground.project(foot.point).position[1]);
  }

  /** ahead 秒以后脚该站的地方，没有投到地面。 */
  private restPoint(root: StrideRoot, { rest }: FootWish, ahead: number): Vec3 {
    const narrow = 1 - this.config.narrow * this.moving;
    const offset = rotate([rest[0] * narrow, 0, rest[2]], root.rotation);
    const point = vec3.add(root.position as Vec3, offset);
    return vec3.addScaled(point, root.velocity as Vec3, ahead);
  }

  /** ahead 秒以后脚踩哪儿。只踩身子那时所在的一层；落点在台上台下的别层，就往身子底下收。 */
  private spot(root: StrideRoot, wish: FootWish, ground: Ground, ahead: number): Vec3 {
    const under = vec3.addScaled(root.position as Vec3, root.velocity as Vec3, ahead);
    const level = ground.project(under).position;
    const wanted = this.restPoint(root, wish, ahead);
    for (const share of DRAW_IN) {
      const { position } = ground.project(vec3.lerp(under, wanted, share));
      if (Math.abs(position[1] - level[1]) < ANOTHER_LEVEL) return position;
    }
    return level;
  }

  private topOnWay(
    foot: StrideFoot,
    { root, wish, ground }: { root: StrideRoot; wish: FootWish; ground: Ground },
  ): number {
    const { period, duty } = this.pace;
    const goal = this.restPoint(root, wish, period * (1 - duty / 2));
    const heights = Array.from({ length: PROBES }, (_, i) => {
      return ground.project(vec3.lerp(foot.point, goal, (i + 1) / PROBES)).position[1];
    });
    return Math.max(foot.point[1], ...heights);
  }

  /** 速度有几成是朝着脚尖的：1 往前走，-1 倒着走，0 横着走。 */
  private along(yaw: number, velocity: Readonly<Vec3>): number {
    const speed = Math.hypot(velocity[0], velocity[2]);
    return speed < 1e-3 ? 0 : (velocity[0] * Math.sin(yaw) + velocity[2] * Math.cos(yaw)) / speed;
  }

  /** 左脚比右脚靠前多少，米，人自己的朝向。手臂和肩膀照它摆。 */
  lead(root: StrideRoot): number {
    const [left, right] = this.feet;
    return unrotate(vec3.sub(left.point, right.point), root.rotation)[2];
  }
}

/** 不能再踩着了：腿够不着，或人已经跨上、跨下高台，它还在原来那层。 */
function isLeft({ point, strained }: StrideFoot, { position }: StrideRoot): boolean {
  return strained || Math.abs(point[1] - position[1]) > ANOTHER_LEVEL;
}

/** 落点往想去的地方挪一步，最多挪 most。 */
function aimAt(swing: Swing, wanted: Vec3, most: number): Vec3 {
  const { goal } = swing;
  const away = goal ? vec3.distance(goal, wanted) : 0;
  swing.goal = goal && away > most ? vec3.lerp(goal, wanted, most / away) : wanted;
  return swing.goal;
}
