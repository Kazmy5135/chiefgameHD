import { clamp, wrapAngle } from '../math/scalar.ts';
import { horizontalDistance, type Vec3, vec3, yawDirection, yawOf } from '../math/vector.ts';
import type { MoveIntent } from '../creature/mover.ts';
import type { Situation } from './situation.ts';

/**
 * 移动时身体朝哪边：
 *   front 朝着走的方向
 *   side  横着走，侧面对着走的方向，尽量让正面朝着目标
 *   ends  两头都能当头，哪头近用哪头
 *   target 始终正对目标
 */
export type Heading = 'front' | 'side' | 'ends' | 'target';
export const HEADINGS = ['front', 'side', 'ends', 'target'] as const;

/** 离目的地这么近算到了，米。 */
const ARRIVE = 0.12;
/** 从多少秒路程外开始减速。 */
const SLOW_TIME = 0.45;

/** 只看自己和目标在哪就够用的部分。 */
type Bearings = Pick<Situation, 'actor' | 'target'>;

export function yawToTarget({ actor, target }: Bearings): number | undefined {
  return target && yawOf(vec3.sub(target.position as Vec3, actor.mover.position));
}

export function facingFor(
  situation: Bearings,
  direction: Readonly<Vec3>,
  heading: Heading,
): number | undefined {
  const travel = yawOf(direction);
  const current = situation.actor.mover.yaw;
  if (heading === 'front') return travel;
  if (heading === 'target') return yawToTarget(situation);
  const [a, b] =
    heading === 'side' ? [travel + Math.PI / 2, travel - Math.PI / 2] : [travel, travel + Math.PI];
  const reference = heading === 'side' ? (yawToTarget(situation) ?? current) : current;
  // 迎着目标走时两侧一样好，按当前朝向挑，不会来回翻身。
  const cost = (yaw: number): number =>
    Math.abs(wrapAngle(yaw - reference)) + 0.6 * Math.abs(wrapAngle(yaw - current));
  return cost(a) <= cost(b) ? a : b;
}

/** 走向一个点，快到时减速。返回还剩多远。 */
export function goTowards(
  situation: Bearings,
  goal: Readonly<Vec3>,
  speed: number,
  heading: Heading,
): { intent: MoveIntent; remaining: number } {
  const offset = vec3.sub(goal as Vec3, situation.actor.mover.position);
  offset[1] = 0;
  const remaining = vec3.length(offset);
  if (remaining < ARRIVE) return { intent: { velocity: [0, 0, 0] }, remaining: 0 };
  const pace = Math.min(speed, remaining / SLOW_TIME);
  const velocity = vec3.scale(offset, pace / remaining);
  return { intent: { velocity, facing: facingFor(situation, offset, heading) }, remaining };
}

/** 绕着目标横移，离得太近太远时顺带修正。side 是 1 或 -1。 */
export function orbit(
  situation: Situation,
  distance: readonly [number, number],
  speed: number,
  side: number,
): Vec3 {
  const { actor, target } = situation;
  if (!target) return [0, 0, 0];
  const toTarget = vec3.sub(target.position as Vec3, actor.mover.position);
  toTarget[1] = 0;
  const gap = vec3.length(toTarget) - actor.radius - target.radius;
  const forward = yawDirection(yawOf(toTarget));
  const around = [forward[2] * side, 0, -forward[0] * side];
  const correction = clamp(gap - clamp(gap, ...distance), -1, 1);
  const direction = vec3.normalize(vec3.addScaled(around, forward, correction * 1.5));
  return vec3.scale(direction, speed);
}

/** 合围时离开该站的位置多远，就用多快补上，1/秒。 */
const SURROUND_GAIN = 4;

/**
 * 跟着目标走，和 others 一起把它围住：各自往左右两个同伴的正中间挪，间隔就自己拉匀了；
 * 同时一起绕着目标转，turn 是弧度/秒。distance 是边到边隔多远。
 */
export function surround(
  { actor, target }: Situation,
  others: readonly Readonly<Vec3>[],
  { distance, speed, turn }: { distance: number; speed: number; turn: number },
): Vec3 {
  if (!target) return [0, 0, 0];
  const bearing = (position: Readonly<Vec3>): number =>
    yawOf(vec3.sub(position as Vec3, target.position as Vec3));
  const own = bearing(actor.mover.position);
  const full = 2 * Math.PI;
  const ahead = others.map((position) => (bearing(position) - own + 2 * full) % full);
  const uneven = others.length > 0 ? (Math.min(...ahead) - (full - Math.max(...ahead))) / 2 : 0;
  const outward = yawDirection(own);
  const radius = distance + actor.radius + target.radius;
  const gap = horizontalDistance(actor.mover.position, target.position) - radius;
  const around = [outward[2], 0, -outward[0]];
  const velocity: Vec3 = [target.velocity[0], 0, target.velocity[2]];
  vec3.addScaled(velocity, outward, -gap * SURROUND_GAIN, velocity);
  vec3.addScaled(velocity, around, (turn + uneven * SURROUND_GAIN) * radius, velocity);
  return vec3.scale(velocity, Math.min(1, speed / Math.max(vec3.length(velocity), 1e-6)));
}
