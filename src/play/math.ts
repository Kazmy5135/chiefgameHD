export type Vec3 = [number, number, number];
export type ReadonlyVec3 = readonly [number, number, number];

export const add = (a: ReadonlyVec3, b: ReadonlyVec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: ReadonlyVec3, b: ReadonlyVec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: ReadonlyVec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: ReadonlyVec3, b: ReadonlyVec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const mix = (a: ReadonlyVec3, b: ReadonlyVec3, t: number): Vec3 => add(a, scale(sub(b, a), t));
export const distance = (a: ReadonlyVec3, b: ReadonlyVec3): number => Math.hypot(...sub(a, b));
/** 只看水平方向的距离。 */
export const planar = (a: ReadonlyVec3, b: ReadonlyVec3): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
export const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

export function normalize(a: ReadonlyVec3): Vec3 {
  const length = Math.hypot(...a);
  return length < 1e-6 ? [0, 0, 0] : scale(a, 1 / length);
}

/** 朝向 0 看着 +Z，绕 +Y 转；右手边是 -X。 */
export const headingOf = (yaw: number): Vec3 => [Math.sin(yaw), 0, Math.cos(yaw)];
export const rightOf = (yaw: number): Vec3 => [-Math.cos(yaw), 0, Math.sin(yaw)];
export const yawTo = (from: ReadonlyVec3, to: ReadonlyVec3): number =>
  Math.atan2(to[0] - from[0], to[2] - from[2]);

export function directionOf(yaw: number, pitch: number): Vec3 {
  const level = Math.cos(pitch);
  return [Math.sin(yaw) * level, Math.sin(pitch), Math.cos(yaw) * level];
}

/** 从 a 转到 b 最近要转多少，-π 到 π。 */
export function turnBetween(a: number, b: number): number {
  const turn = (b - a) % (Math.PI * 2);
  if (turn > Math.PI) return turn - Math.PI * 2;
  return turn < -Math.PI ? turn + Math.PI * 2 : turn;
}

/** 每秒跟上 rate 成（指数），这一步该走剩下的几成。 */
export const follow = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

/** 朝目标走，一步最多 step。 */
export const approach = (value: number, target: number, step: number): number =>
  value + clamp(target - value, -step, step);

/** 俯看离 from 最近的一处。 */
export function nearestTo(points: readonly ReadonlyVec3[], from: ReadonlyVec3): ReadonlyVec3 {
  return [...points].sort((a, b) => planar(a, from) - planar(b, from))[0];
}
