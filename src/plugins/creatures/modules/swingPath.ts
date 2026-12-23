import type { Ground } from '../creature/ground.ts';
import { clamp, lerp, saturate, smoothstep } from '../math/scalar.ts';
import { type Vec3, vec3, yawDirection } from '../math/vector.ts';

/** 高低差过了这么多算台阶，不算坡，米。 */
export const LEDGE = 0.3;
/** 起脚时沿路看几处地面。 */
const SAMPLES = 12;
/** 脚有大小：离台沿这么远就得够高，过了台沿这么远才往下放，米。 */
const CLEARANCE = 0.25;
/** 落点四周看几个方向、每个方向看多远有没有台沿，米。 */
const BEARINGS = 8;
const KEEP_OFF = [0.12, 0.24, 0.36, 0.48] as const;
/** 比身体低这么多的地方腿伸不到，米；往身体那边挪几成去找。 */
const DEEP = 0.6;
const INWARD = [0.12, 0.24, 0.36, 0.48, 0.6] as const;
/** 过台沿时只比台面高出平常抬脚的几成，不然膝盖收不了那么高。 */
const OVER_LEDGE = 0.45;
/** 平地上往前送的起止、提到最高的时刻，都是占整步的比例。 */
const FORWARD = [0.05, 0.9] as const;
const RAISED = 0.4;
/** 过台沿的时刻只能在这一段里：太早脚来不及提，太晚来不及放。 */
const RISING = [0.28, 0.62] as const;
const FALLING = [0.4, 0.74] as const;

/** 一步中间要跨过什么。 */
export interface Crossing {
  /** 沿路最高的地面，世界坐标。 */
  readonly top: number;
  /** 走到几成之前要提够高；不用上台阶就没有。 */
  readonly up: number | undefined;
  /** 走过几成才能往下放；不用下台阶就没有。 */
  readonly down: number | undefined;
}

/** 起脚时看一眼路上的台沿。 */
export function surveySwing(from: Readonly<Vec3>, to: Readonly<Vec3>, ground: Ground): Crossing {
  const high = Math.max(from[1], to[1]);
  const heights = Array.from({ length: SAMPLES + 1 }, (_, i) => {
    const [x, , z] = vec3.lerp(from as Vec3, to as Vec3, i / SAMPLES);
    return ground.project([x, high, z]).position[1];
  });
  const margin = CLEARANCE / Math.max(Math.hypot(to[0] - from[0], to[2] - from[2]), CLEARANCE);
  const up = heights.findIndex((height) => height > from[1] + LEDGE);
  const down = heights.findLastIndex((height) => height > to[1] + LEDGE);
  return {
    top: Math.max(high, ...heights),
    up: up < 0 ? undefined : saturate((up - 1) / SAMPLES - margin),
    down: down < 0 ? undefined : saturate((down + 1) / SAMPLES + margin),
  };
}

/** 台沿边上的落点该挪多少：身体已经在台上就踩到台上来，还在台下就离台沿远一点。 */
export function besideLedge(point: Readonly<Vec3>, body: Readonly<Vec3>, ground: Ground, deep = DEEP): Vec3 {
  return ontoLedge(point, body, ground, deep) ?? clearOfLedge(point, ground);
}

/** 落点在身体下面太深，腿伸不到：往身体那边找一处够得着的。 */
function ontoLedge(
  point: Readonly<Vec3>,
  body: Readonly<Vec3>,
  ground: Ground,
  deep: number,
): Vec3 | undefined {
  const reachable = (share: number): Vec3 | undefined => {
    const [x, , z] = vec3.lerp(point as Vec3, body as Vec3, share);
    const { position } = ground.project([x, body[1], z]);
    return body[1] - position[1] < deep ? position : undefined;
  };
  if (reachable(0)) return undefined;
  const share = INWARD.find((value) => reachable(value) !== undefined);
  // 刚过台沿的那一处脚只踩住一半，再往里一格。
  const place = share && (reachable(share + INWARD[0]) ?? reachable(share));
  return place ? vec3.sub(place, point as Vec3) : undefined;
}

/** 贴着台沿的脚一提就蹭进台板里，往外让。 */
function clearOfLedge(point: Readonly<Vec3>, ground: Ground): Vec3 {
  const away: Vec3 = [0, 0, 0];
  for (let i = 0; i < BEARINGS; i++) {
    const outward = yawDirection((i / BEARINGS) * 2 * Math.PI);
    const near = KEEP_OFF.find(
      (distance) =>
        ground.project(vec3.addScaled(point as Vec3, outward, distance)).position[1] > point[1] + LEDGE,
    );
    const push = near === undefined ? 0 : near - KEEP_OFF[KEEP_OFF.length - 1] - KEEP_OFF[0];
    // 几个方向都碰到同一条沿，取推得最远的那个，不叠加。
    if (-push > vec3.length(away)) vec3.scale(outward, push, away);
  }
  return away;
}

/** 迈到 t（0–1）时脚在哪：先提起来，再往前送，最后直着扎下去；台沿前提够，过了台沿再放。 */
export function swingPoint(
  { from, to, crossing }: { from: Readonly<Vec3>; to: Readonly<Vec3>; crossing: Crossing },
  lift: number,
  t: number,
): Vec3 {
  const rising = crossing.up === undefined ? undefined : passing(crossing.up, RISING);
  const falling = crossing.down === undefined ? undefined : passing(crossing.down, FALLING);
  const first = rising ?? { share: 0, time: FORWARD[0] };
  const last = falling ?? { share: 1, time: FORWARD[1] };
  const pace = Math.max(last.share - first.share, 0.1) / Math.max(last.time - first.time, 0.1);
  const point = vec3.lerp(from as Vec3, to as Vec3, smoothstep(first.share + (t - first.time) * pace));
  const level = rising === undefined && falling === undefined;
  const top = crossing.top + (level ? lift : lift * OVER_LEDGE);
  const raised = rising?.time ?? RAISED;
  const lowering = Math.max(raised, falling?.time ?? RAISED);
  point[1] =
    t < lowering
      ? lerp(from[1], top, smoothstep(t / raised))
      : lerp(top, to[1], ((t - lowering) / (1 - lowering)) ** 2.5);
  return point;
}

/** 迈到什么时候到台沿跟前；不用上台阶就没有。 */
export function edgeTime({ up }: Crossing): number {
  return up === undefined ? Infinity : passing(up, RISING).time;
}

/** 迈到什么时候才算过了台沿，能往下放；平地上一直能。 */
export function clearTime(crossing: Crossing): number {
  if (crossing.down !== undefined) return passing(crossing.down, FALLING).time;
  return crossing.up === undefined ? 0 : edgeTime(crossing);
}

/** 平地的节奏在什么时刻走到 distance 这么远，再收进允许的范围；share 是 smoothstep 之前的进度。 */
function passing(
  distance: number,
  [earliest, latest]: readonly [number, number],
): Record<'share' | 'time', number> {
  const share = 0.5 - Math.sin(Math.asin(1 - 2 * distance) / 3);
  return { share, time: clamp(lerp(...FORWARD, share), earliest, latest) };
}
