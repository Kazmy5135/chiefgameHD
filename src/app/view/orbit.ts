/** 绕着一样东西看。yaw 0 是正对它，pitch 是俯角，都是度；zoom 是比默认近几倍。 */
export interface Orbit {
  readonly yaw: number;
  readonly pitch: number;
  readonly zoom: number;
}

export const FRONT_ORBIT: Orbit = { yaw: 35, pitch: 10, zoom: 1 };

/** 再低镜头就钻进地板，再高就分不清左右。 */
const PITCH_RANGE = [1, 80] as const;
const ZOOM_RANGE = [0.5, 3] as const;
const DEGREES = 180 / Math.PI;

/** 像用手拨它：往右拖它往右转，往下拖就从更高处看。turn 是弧度，往右、往上为正；zoomBy 是再近几倍。 */
export function turnOrbit(
  { yaw, pitch, zoom }: Orbit,
  [right, up]: readonly [number, number],
  zoomBy: number,
): Orbit {
  return {
    yaw: (yaw - right * DEGREES) % 360,
    pitch: clamp(pitch - up * DEGREES, PITCH_RANGE),
    zoom: clamp(zoom * zoomBy, ZOOM_RANGE),
  };
}

function clamp(value: number, [low, high]: readonly [number, number]): number {
  return Math.min(high, Math.max(low, value));
}
