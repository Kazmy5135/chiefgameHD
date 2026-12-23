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
import { orientation, type Quat, quat, rotate, type Vec3, vec3, yawOf, yawRotation } from '../math/vector.ts';
import type { RootMotion } from '../modules/gait.ts';
import type { Ground } from './ground.ts';
import type { Slot } from './slots.ts';

/** 分量主要在这里：重的加速慢、转身慢。 */
export const moverSchema = z.strictObject({
  /** 米/秒²。 */
  acceleration: z.number().positive(),
  braking: z.number().positive(),
  /** 度/秒、度/秒²。 */
  turnRate: z.number().positive(),
  turnAcceleration: z.number().positive(),
});

export type MoverConfig = z.output<typeof moverSchema>;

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
  private readonly walk: Vec3 = [0, 0, 0];
  private readonly config: MoverConfig;
  private leap: Leap | undefined;
  private slot: Slot | undefined;

  constructor(config: MoverConfig) {
    this.config = config;
  }

  get mode(): 'walk' | 'leap' | 'attached' {
    return this.leap ? 'leap' : this.slot ? 'attached' : 'walk';
  }

  place(position: Readonly<Vec3>, yaw: number): void {
    vec3.copy(position as Vec3, this.position);
    this.yaw = yaw;
    quat.copy(yawRotation(yaw), this.rotation);
    this.leap = undefined;
    this.slot = undefined;
  }

  /** 直接挂上去，出场时用。 */
  attach(slot: Slot): void {
    this.leap = undefined;
    this.slot = slot;
    this.followSlot(slot);
  }

  /** 掉下来或被扯下来，从当前位置落到地面。 */
  startLeap(goal: Slot | Readonly<Vec3>, duration: number, height: number): void {
    const slot = 'read' in goal ? goal : undefined;
    const to = slot ? [...slot.read().position] : [...(goal as Vec3)];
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
    if (this.leap) this.advanceLeap(this.leap, dt);
    else if (this.slot) this.followSlot(this.slot);
    else {
      this.turn(intent, authored.track, dt);
      this.stride(intent, authored, ground, dt);
      return;
    }
    vec3.scale(vec3.sub(this.position, before), 1 / dt, this.velocity);
    vec3.zero(this.walk);
    this.yawRate = 0;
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
    const goal = vec3.scale(intent.velocity as Vec3, authored.steer);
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

  private advanceLeap(leap: Leap, dt: number): void {
    leap.elapsed += dt;
    const t = saturate(leap.elapsed / leap.duration);
    // 落点跟着走：蟹在挪，跳上去的铆钉也得跟着修正。
    const goal = leap.slot?.read();
    const to = (goal?.position ?? leap.to) as Vec3;
    const toRotation = goal ? orientation(goal.up, goal.forward) : leap.toRotation;
    vec3.lerp(leap.from, to, t, this.position);
    this.position[1] += 4 * leap.height * t * (1 - t);
    quat.slerp(leap.fromRotation, toRotation, smoothstep(t), this.rotation);
    if (t < 1) return;
    this.leap = undefined;
    this.slot = leap.slot;
  }

  private followSlot(slot: Slot): void {
    const { position, up, forward } = slot.read();
    vec3.copy(position as Vec3, this.position);
    quat.copy(orientation(up, forward), this.rotation);
    this.yaw = yawOf(rotate([0, 0, 1], this.rotation));
  }
}
