import { clamp } from '../math/scalar.ts';
import { quat, type Quat, type Vec3, vec3 } from '../math/vector.ts';

/** 挪得比这还少就当没动，米。 */
const STILL = 1e-4;

/** 沿原方向把 point 挪到离 anchor 正好 distance 处，返回挪了多远的平方。每步要走上千遍，所以不建中间数组。 */
export function placeAt(anchor: Readonly<Vec3>, point: Vec3, distance: number): number {
  const x = point[0] - anchor[0];
  const y = point[1] - anchor[1];
  const z = point[2] - anchor[2];
  const length = Math.sqrt(x * x + y * y + z * z);
  if (length <= 1e-9) return 0;
  const share = distance / length;
  point[0] = anchor[0] + x * share;
  point[1] = anchor[1] + y * share;
  point[2] = anchor[2] + z * share;
  return (distance - length) ** 2;
}

/** 从 from 指向 to 的单位方向。 */
export function toward(from: Readonly<Vec3>, to: Readonly<Vec3>): Vec3 {
  const x = to[0] - from[0];
  const y = to[1] - from[1];
  const z = to[2] - from[2];
  const length = Math.sqrt(x * x + y * y + z * z);
  return length > 1e-5 ? [x / length, y / length, z / length] : [0, 0, 0];
}

/** 把单位方向限制在 axis 周围 limit 弧度的锥里。 */
export function withinCone(axis: Readonly<Vec3>, direction: Vec3, limit: number): Vec3 {
  const cosine = axis[0] * direction[0] + axis[1] * direction[1] + axis[2] * direction[2];
  if (Math.acos(clamp(cosine, -1, 1)) <= limit) return direction;
  const side = perpendicular(direction, axis);
  return vec3.addScaled(vec3.scale(axis as Vec3, Math.cos(limit)), side, Math.sin(limit));
}

/** 从头往后的一串节点，拐得太急的地方切着角过：每节最多拐 limit 弧度，长度不变，过了弯再回到原来的路上。 */
export function easeCorners(points: readonly Vec3[], lengths: readonly number[], limit: number): void {
  let before = toward(points[0], points[1]);
  for (let i = 1; i < lengths.length; i++) {
    const wanted = toward(points[i], points[i + 1]);
    before = withinCone(before, wanted, limit);
    vec3.addScaled(points[i], before, lengths[i], points[i + 1]);
  }
}

/** 去掉沿 axis 的分量再归一；正好平行时随便给一个垂直的。 */
export function perpendicular(vector: Readonly<Vec3>, axis: Readonly<Vec3>, out: Vec3 = [0, 0, 0]): Vec3 {
  const along = -(vector[0] * axis[0] + vector[1] * axis[1] + vector[2] * axis[2]);
  vec3.addScaled(vector as Vec3, axis as Vec3, along, out);
  if (vec3.length(out) > 1e-6) return vec3.normalize(out, out);
  vec3.cross(axis as Vec3, Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], out);
  return vec3.normalize(out, out);
}

/**
 * 两头不动，让中间的节点每节长度都对：从 end 往根拉一遍，再从根往外推一遍，来回几次。
 * 够不着时就是一条伸直的线，最后一节对不上。clear 把中间的节点从墙里推出来。
 * 一遍下来谁也没怎么挪，就不再来了。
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
    let moved = 0;
    for (let i = end - 1; i > 0; i--) {
      moved = Math.max(moved, placeAt(points[i + 1], points[i], lengths[i] * stretch));
    }
    for (let i = 0; i < end - 1; i++) {
      moved = Math.max(moved, placeAt(points[i], points[i + 1], lengths[i] * stretch));
    }
    if (moved < STILL ** 2) return;
  }
}

/** 一串节点的重心。 */
export function centroid(points: readonly Vec3[]): Vec3 {
  const sum = points.reduce((total, point) => vec3.add(total, point), [0, 0, 0]);
  return vec3.scale(sum, 1 / points.length);
}

/** 整条平移，让重心落在 goal。 */
export function recenter(points: readonly Vec3[], goal: Readonly<Vec3>): void {
  const offset = vec3.sub(goal as Vec3, centroid(points));
  for (const point of points) vec3.add(point, offset, point);
}

/** 从一个单位方向转到另一个，转得最少的那种转法。 */
export function shortestTurn(from: Readonly<Vec3>, to: Readonly<Vec3>): Quat {
  const cosine = vec3.dot(from as Vec3, to as Vec3);
  if (cosine < -0.999999) return quat.fromAxisAngle(perpendicular([0, 0, 1], from), Math.PI);
  const turn: Quat = [
    from[1] * to[2] - from[2] * to[1],
    from[2] * to[0] - from[0] * to[2],
    from[0] * to[1] - from[1] * to[0],
    1 + cosine,
  ];
  return quat.normalize(turn, turn);
}
