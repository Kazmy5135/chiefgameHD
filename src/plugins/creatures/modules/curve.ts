import { clamp } from '../math/scalar.ts';
import { type Vec3, vec3 } from '../math/vector.ts';

/** 沿原方向把 point 挪到离 anchor 正好 distance 处。 */
export function placeAt(anchor: Readonly<Vec3>, point: Vec3, distance: number): void {
  const direction = vec3.sub(point, anchor as Vec3);
  const length = vec3.length(direction);
  if (length > 1e-9) vec3.addScaled(anchor as Vec3, direction, distance / length, point);
}

/** 把单位方向限制在 axis 周围 limit 弧度的锥里。 */
export function withinCone(axis: Readonly<Vec3>, direction: Vec3, limit: number): Vec3 {
  const angle = Math.acos(clamp(vec3.dot(axis as Vec3, direction), -1, 1));
  if (angle <= limit) return direction;
  const side = perpendicular(direction, axis);
  return vec3.addScaled(vec3.scale(axis as Vec3, Math.cos(limit)), side, Math.sin(limit));
}

/** 从头往后的一串节点，拐得太急的地方切着角过：每节最多拐 limit 弧度，长度不变，过了弯再回到原来的路上。 */
export function easeCorners(points: readonly Vec3[], lengths: readonly number[], limit: number): void {
  let before = vec3.normalize(vec3.sub(points[1], points[0]));
  for (let i = 1; i < lengths.length; i++) {
    const wanted = vec3.normalize(vec3.sub(points[i + 1], points[i]));
    before = withinCone(before, wanted, limit);
    vec3.addScaled(points[i], before, lengths[i], points[i + 1]);
  }
}

/** 去掉沿 axis 的分量再归一；正好平行时随便给一个垂直的。 */
export function perpendicular(vector: Readonly<Vec3>, axis: Readonly<Vec3>): Vec3 {
  const flat = vec3.addScaled(vector as Vec3, axis as Vec3, -vec3.dot(vector as Vec3, axis as Vec3));
  if (vec3.length(flat) > 1e-6) return vec3.normalize(flat);
  return vec3.normalize(vec3.cross(axis as Vec3, Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
}

/**
 * 两头不动，让中间的节点每节长度都对：从 end 往根拉一遍，再从根往外推一遍，来回几次。
 * 够不着时就是一条伸直的线，最后一节对不上。clear 把中间的节点从墙里推出来。
 */
export function bridge(
  points: readonly Vec3[],
  lengths: readonly number[],
  end: number,
  {
    rounds,
    stretch = 1,
    clear,
  }: { rounds: number; stretch?: number; clear?: (point: Vec3, i: number) => void },
): void {
  for (let round = 0; round < rounds; round++) {
    if (clear) for (let i = 1; i < end; i++) clear(points[i], i);
    for (let i = end - 1; i > 0; i--) placeAt(points[i + 1], points[i], lengths[i] * stretch);
    for (let i = 0; i < end - 1; i++) placeAt(points[i], points[i + 1], lengths[i] * stretch);
  }
}
