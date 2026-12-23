type Point = readonly [number, number, number];

const MAX_PITCH = 1.5;

/** 视线：yaw 为 0 时看向 -Z，往右转为正；pitch 往上为正。弧度。 */
export interface Gaze {
  readonly yaw: number;
  readonly pitch: number;
}

export function gazeBetween(position: Point, target: Point): Gaze {
  const [x, y, z] = target.map((value, axis) => value - position[axis]);
  return { yaw: Math.atan2(x, -z), pitch: Math.atan2(y, Math.hypot(x, z)) };
}

export function turnGaze({ yaw, pitch }: Gaze, [right, up]: readonly [number, number]): Gaze {
  return { yaw: yaw + right, pitch: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch + up)) };
}

export function directionOf({ yaw, pitch }: Gaze): Point {
  const level = Math.cos(pitch);
  return [Math.sin(yaw) * level, Math.sin(pitch), -Math.cos(yaw) * level];
}
