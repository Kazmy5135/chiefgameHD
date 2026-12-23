import { clamp, wrapAngle } from '../math/scalar.ts';
import { type Vec3, vec3, yawDirection, yawOf } from '../math/vector.ts';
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

export function yawToTarget({ actor, target }: Situation): number | undefined {
  return target && yawOf(vec3.sub(target.position as Vec3, actor.mover.position));
}

export function facingFor(
  situation: Situation,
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
  situation: Situation,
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
