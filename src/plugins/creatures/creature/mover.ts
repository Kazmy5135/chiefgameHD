import { z } from 'zod';
import {
  clamp,
  DEGREES,
  follow,
  lerp,
  moveTowards,
  saturate,
  smoothstep,
  wrapAngle,
} from '../math/scalar.ts';
import {
  orientation,
  type Quat,
  quat,
  rotate,
  UP,
  type Vec3,
  vec3,
  yawDirection,
  yawOf,
  yawRotation,
} from '../math/vector.ts';
import type { RootMotion } from '../modules/gait.ts';
import type { Ground } from './ground.ts';
import type { Slot } from './slots.ts';
import { Winding } from './winding.ts';

/** 分量主要在这里：重的加速慢、转身慢。 */
export const moverSchema = z.strictObject({
  /** 米/秒²。 */
  acceleration: z.number().positive(),
  braking: z.number().positive(),
  /** 度/秒、度/秒²。 */
  turnRate: z.number().positive(),
  turnAcceleration: z.number().positive(),
  /** 只能朝着头的方向走，拐弯靠头带：长条身体用，不然身子会对折。 */
  headFirst: z.boolean().default(false),
});

export type MoverConfig = z.output<typeof moverSchema>;

/** 只能朝前走的，背对着去处时还剩几成速度：边挪边转，转得过弯来。 */
const TURNING_PACE = 0.25;

/** 行为想要的移动。 */
export interface MoveIntent {
  /** 世界坐标，米/秒。 */
  readonly velocity: Readonly<Vec3>;
  /** 想朝哪边，弧度；不写就保持。 */
  readonly facing?: number;
}

/** 动作数据给的整体移动，已过弹簧。 */
export interface AuthoredMove {
  readonly forward: number;
  readonly side: number;
  readonly steer: number;
  readonly track: number;
}

interface Leap {
  readonly from: Vec3;
  readonly fromRotation: Quat;
  readonly slot: Slot | undefined;
  readonly to: Vec3;
  readonly toRotation: Quat;
  readonly duration: number;
  readonly height: number;
  elapsed: number;
}

/** 根的高度跟地面走多快，1/秒；上台阶时身体是滑上去的，不是弹上去的。 */
const CLIMB_RATE = 7;
/** 转身提前收速，留的余量。 */
const TURN_MARGIN = 0.8;

/** 整只怪在世界里的位置和朝向：在地上走、跳起来、挂在别的东西上。 */
export class Mover implements RootMotion {
  readonly position: Vec3 = [0, 0, 0];
  readonly rotation: Quat = quat.identity();
  readonly velocity: Vec3 = [0, 0, 0];
  yawRate = 0;
  yaw = 0;
  /** 被直接挪到别处的次数；身上带惯性的东西看到它变了就重新摆好，不从老地方甩过来。 */
  teleports = 0;
  private readonly walk: Vec3 = [0, 0, 0];
  private readonly config: MoverConfig;
  private leap: Leap | undefined;
  private slot: Slot | undefined;
  /** 盘在别人身上的一圈里；不是就没有。 */
  winding: Winding | undefined;
  /** 沿横梁挪了多远，米。 */
  private slid = 0;
  /** 吊着的身体此刻的位置，掉下来从这里开始掉；由吊挂模块写。 */
  hanging: { readonly position: Vec3; readonly rotation: Quat } | undefined;

  /** 挂着时身体比落脚的位置低多少，米；站在上面的怪是 0。 */
  private readonly drop: number;

  constructor(config: MoverConfig, drop = 0) {
    this.config = config;
    this.drop = drop;
  }

  get mode(): 'walk' | 'leap' | 'attached' {
    return this.leap ? 'leap' : this.slot ? 'attached' : 'walk';
  }

  /** 正吊在位置下面，不是踩着、嵌着、趴着。 */
  get hung(): boolean {
    return this.drop > 0 && this.slot !== undefined && !this.slot.perch;
  }

  /** 能来回挪的方向；待的地方不能挪就没有。 */
  get rail(): Vec3 | undefined {
    const rail = this.slot?.read().rail;
    return rail && vec3.normalize(rail as Vec3);
  }

  /** 沿横梁挪到头了；挂着却没有横梁可挪，也算到头。 */
  get atRailEnd(): boolean {
    return this.reached(this.slid) || (this.slot !== undefined && !this.rail);
  }

  /** 沿横梁退到另一头了。 */
  get atRailStart(): boolean {
    return this.reached(-this.slid);
  }

  private reached(slid: number): boolean {
    const rail = this.slot?.read().rail;
    return rail !== undefined && slid >= vec3.length(rail as Vec3) - 1e-3;
  }

  place(position: Readonly<Vec3>, yaw: number): void {
    vec3.copy(position as Vec3, this.position);
    this.yaw = yaw;
    quat.copy(yawRotation(yaw), this.rotation);
    this.leap = undefined;
    this.slot = undefined;
    this.winding = undefined;
    vec3.zero(this.walk);
  }

  /** 直接挂上去，出场时用。 */
  attach(slot: Slot): void {
    this.leap = undefined;
    this.slot = slot;
    this.slid = 0;
    this.winding = this.windInto(slot);
    this.yaw = yawOf(slot.read().forward);
    this.teleports++;
    this.followSlot(slot);
  }

  /** 掉下来或被扯下来，从当前位置落到地面。 */
  startLeap(goal: Slot | Readonly<Vec3>, duration: number, height: number): void {
    const slot = 'read' in goal ? goal : undefined;
    if (this.hanging) {
      vec3.copy(this.hanging.position, this.position);
      quat.copy(this.hanging.rotation, this.rotation);
    }
    this.winding = slot && this.windInto(slot);
    const to = [...((this.winding?.sample(0) ?? slot?.read().position ?? goal) as Vec3)];
    if (slot && !slot.perch) to[1] -= this.drop;
    const heading = vec3.sub(to, this.position);
    if (Math.hypot(heading[0], heading[2]) > 0.05) this.yaw = yawOf(heading);
    this.leap = {
      from: [...this.position],
      fromRotation: [...this.rotation],
      slot,
      to,
      toRotation: yawRotation(this.yaw),
      duration,
      height,
      elapsed: 0,
    };
    this.slot = undefined;
  }

  update(intent: MoveIntent, authored: AuthoredMove, ground: Ground, dt: number): void {
    const before = [...this.position];
    this.winding?.refresh();
    if (this.leap) this.advanceLeap(this.leap, dt);
    else if (this.slot) {
      this.slide(this.slot, intent, authored, dt);
      // 吊在链子上的能自己转着看人，嵌着、趴着的跟着待的地方。
      if (this.hung) this.turn(intent, authored.track, dt);
      this.followSlot(this.slot);
    } else {
      this.turn(intent, authored.track, dt);
      this.stride(intent, authored, ground, dt);
      return;
    }
    vec3.scale(vec3.sub(this.position, before), 1 / dt, this.velocity);
    vec3.zero(this.walk);
    if (!this.hung) this.yawRate = 0;
  }

  private turn({ facing }: MoveIntent, track: number, dt: number): void {
    const error = facing === undefined ? 0 : wrapAngle(facing - this.yaw);
    const limit = this.config.turnRate * DEGREES;
    const acceleration = this.config.turnAcceleration * DEGREES;
    // 按还剩的角度收速，刚好停在目标朝向上，不来回摆。
    const speed = Math.min(limit, Math.sqrt(2 * acceleration * Math.abs(error)) * TURN_MARGIN);
    const goal = clamp(error / dt, -speed, speed) * track;
    this.yawRate = moveTowards(this.yawRate, goal, acceleration * dt);
    this.yaw = wrapAngle(this.yaw + this.yawRate * dt);
    quat.copy(yawRotation(this.yaw), this.rotation);
  }

  private stride(intent: MoveIntent, authored: AuthoredMove, ground: Ground, dt: number): void {
    const goal = vec3.scale(this.heading(intent.velocity as Vec3), authored.steer);
    const change = vec3.sub(goal, this.walk);
    const speedingUp = vec3.length(goal) > vec3.length(this.walk);
    const limit = (speedingUp ? this.config.acceleration : this.config.braking) * dt;
    const size = vec3.length(change);
    vec3.addScaled(this.walk, change, size > limit ? limit / size : 1, this.walk);
    vec3.add(this.walk, rotate([authored.side, 0, authored.forward], this.rotation), this.velocity);
    vec3.addScaled(this.position, this.velocity, dt, this.position);
    const height = ground.project(this.position).position[1];
    this.position[1] = lerp(this.position[1], height, follow(CLIMB_RATE, dt));
  }

  private heading(velocity: Vec3): Vec3 {
    if (!this.config.headFirst) return velocity;
    const forward = yawDirection(this.yaw);
    const pace = Math.max(vec3.dot(velocity, forward), vec3.length(velocity) * TURNING_PACE);
    return vec3.scale(forward, pace);
  }

  private advanceLeap(leap: Leap, dt: number): void {
    leap.elapsed += dt;
    const t = saturate(leap.elapsed / leap.duration);
    // 落点跟着走：蟹在挪，跳上去的铆钉也得跟着修正。
    const goal = leap.slot?.read();
    const drop = leap.slot?.perch ? 0 : this.drop;
    const place = this.winding?.sample(0) ?? (goal?.position as Vec3 | undefined);
    const to = place ? vec3.addScaled(place, UP as Vec3, -drop) : leap.to;
    const toRotation = goal ? orientation(goal.up, this.winding?.tangent ?? goal.forward) : leap.toRotation;
    vec3.lerp(leap.from, to, t, this.position);
    this.position[1] += 4 * leap.height * t * (1 - t);
    quat.slerp(leap.fromRotation, toRotation, smoothstep(t), this.rotation);
    if (t < 1) return;
    this.leap = undefined;
    this.slot = leap.slot;
    this.slid = 0;
  }

  /** 挂着时沿横梁挪；没有横梁就待在原地。 */
  private slide(slot: Slot, intent: MoveIntent, authored: AuthoredMove, dt: number): void {
    if (this.winding) {
      const wanted = vec3.dot(intent.velocity as Vec3, this.winding.tangent);
      this.winding.advance((wanted * authored.steer + authored.forward) * dt);
      return;
    }
    const { rail, forward } = slot.read();
    if (!rail) return;
    const half = vec3.length(rail as Vec3);
    const along = vec3.scale(rail as Vec3, 1 / half);
    // 动作给的前进顺着想去的方向走，这样一步一顿的节奏由动作定。
    const wanted = vec3.dot(intent.velocity as Vec3, along);
    const facing = Math.sign(wanted || vec3.dot(forward as Vec3, along)) || 1;
    const speed = wanted * authored.steer + authored.forward * facing;
    this.slid = clamp(this.slid + speed * dt, -half, half);
  }

  private windInto(slot: Slot): Winding | undefined {
    if (!slot.read().loop) return undefined;
    return new Winding(() => slot.read().loop!, this.position);
  }

  private followSlot(slot: Slot): void {
    const { position, up, forward, rail } = slot.read();
    const { winding } = this;
    vec3.copy(winding?.sample(0) ?? (position as Vec3), this.position);
    if (rail) vec3.addScaled(this.position, vec3.normalize(rail as Vec3), this.slid, this.position);
    if (this.hung) return;
    quat.copy(orientation(up, winding?.tangent ?? forward), this.rotation);
    this.yaw = yawOf(rotate([0, 0, 1], this.rotation));
  }
}
