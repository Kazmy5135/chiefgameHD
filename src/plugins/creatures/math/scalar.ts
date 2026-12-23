export const DEGREES = Math.PI / 180;

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function saturate(value: number): number {
  return clamp(value, 0, 1);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 0 到 1 的平滑过渡，两端速度为 0。 */
export function smoothstep(value: number): number {
  const t = saturate(value);
  return t * t * (3 - 2 * t);
}

/** 折回到 -π 到 π。 */
export function wrapAngle(angle: number): number {
  const turns = angle / (2 * Math.PI);
  return (turns - Math.round(turns)) * 2 * Math.PI;
}

/** 指数趋近一步的比例，结果与步长无关。rate 越大跟得越紧，单位 1/秒。 */
export function follow(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

/** 每步最多走 step。 */
export function moveTowards(value: number, goal: number, step: number): number {
  return value + clamp(goal - value, -step, step);
}
