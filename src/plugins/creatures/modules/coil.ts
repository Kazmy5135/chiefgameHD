import { clamp, saturate } from '../math/scalar.ts';
import { quat, rotate, UP, type Vec3, vec3 } from '../math/vector.ts';
import { perpendicular } from './curve.ts';

/** 触腕从哪里开始贴上去，贴上之后往哪边走。 */
export interface Contact {
  /** 第一个贴着的节点在哪，世界坐标，已经留出腕自己的粗细。 */
  readonly point: Readonly<Vec3>;
  /** 贴上那一刻的走向。 */
  readonly tangent: Readonly<Vec3>;
  /** 从接触点指向被缠的东西，腹面朝这边。 */
  readonly inward: Readonly<Vec3>;
  /** 从接触点到圆心多远；Infinity 是平面，只贴不缠。 */
  readonly radius: number;
}

/** 每绕一圈往旁边错开几个腕粗，不叠在自己身上。 */
const CLEARANCE = 2.2;

/**
 * 贴着圆柱绕：每一节都是圆的一条弦，所以节点正好落在表面上。
 * amount 从 0 到 1 时从接触点往梢一节一节贴上去，没贴上的沿切线伸着，和绳子缠柱子一样。
 */
export function coil(
  { point, tangent, inward, radius }: Contact,
  lengths: readonly number[],
  thickness: number,
  amount: number,
): { points: Vec3[]; inwards: Vec3[] } {
  const axis = vec3.normalize(vec3.cross(tangent as Vec3, inward as Vec3));
  const rise = Number.isFinite(radius) ? (CLEARANCE * thickness) / (2 * Math.PI * radius) : 0;
  const points: Vec3[] = [[...point]];
  const inwards: Vec3[] = [];
  let turned = 0;
  lengths.forEach((length, i) => {
    const flat = length / Math.hypot(1, rise);
    const step = 2 * Math.asin(clamp(flat / (2 * radius), 0, 1));
    const share = saturate(amount * lengths.length - i);
    // 弦的方向是两端切线的平均；第一节也从切线转半步。
    const turn = quat.fromAxisAngle(axis, turned + (step * share) / 2);
    turned += step * share;
    const along = vec3.scale(rotate(tangent, turn), flat);
    vec3.addScaled(along, axis, -flat * rise * share, along);
    points.push(placeNext(points[i], along, length));
    inwards.push(rotate(inward, turn));
  });
  return { points, inwards };
}

function placeNext(from: Vec3, along: Vec3, length: number): Vec3 {
  return vec3.addScaled(from, vec3.normalize(along), length);
}

/** 从 from 那边过来，缠一根竖着的柱子：切着边贴上去。spin 是绕的方向，1 从上看逆时针。 */
export function contactPost(
  center: Readonly<Vec3>,
  radius: number,
  from: Readonly<Vec3>,
  spin: number,
): Contact {
  const away = vec3.sub(from as Vec3, center as Vec3);
  away[1] = 0;
  const distance = Math.max(vec3.length(away), radius);
  const turn = quat.fromAxisAngle(UP as Vec3, spin * Math.acos(radius / distance));
  const outward = rotate(vec3.length(away) > 1e-6 ? vec3.normalize(away) : [0, 0, 1], turn);
  return {
    point: vec3.addScaled(center as Vec3, outward, radius),
    tangent: vec3.scale(vec3.cross(UP as Vec3, outward), spin),
    inward: vec3.negate(outward),
    radius,
  };
}

/** 已经卷住了东西：东西跟着腕走，圆心在腕的侧面。返回接触方式和圆心。 */
export function contactCarried(
  point: Readonly<Vec3>,
  along: Readonly<Vec3>,
  radius: number,
  spin: number,
): { contact: Contact; center: Vec3 } {
  const tangent = vec3.normalize(along as Vec3);
  const inward = vec3.scale(vec3.cross(perpendicular(UP, tangent), tangent), spin);
  return {
    contact: { point, tangent, inward, radius },
    center: vec3.addScaled(point as Vec3, inward, radius),
  };
}
