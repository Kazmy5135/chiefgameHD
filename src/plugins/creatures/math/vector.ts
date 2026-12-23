import { quatn as quat, vec3n as vec3 } from 'wgpu-matrix';

/** 模拟全程用双精度数组：脚的位置要在离原点几十米处仍稳在毫米以内。 */
export type Vec3 = number[];
export type Quat = number[];
export { quat, vec3 };

export const UP: Readonly<Vec3> = [0, 1, 0];
export const FORWARD: Readonly<Vec3> = [0, 0, 1];

export function rotate(vector: Readonly<Vec3>, rotation: Readonly<Quat>, out?: Vec3): Vec3 {
  return vec3.transformQuat(vector as Vec3, rotation as Quat, out);
}

/** 世界方向换到 rotation 的局部。 */
export function unrotate(vector: Readonly<Vec3>, rotation: Readonly<Quat>, out?: Vec3): Vec3 {
  // 等于先把 rotation 取共轭再转；这里一步里要调几千次，省下那个中间量
  const [x, y, z] = vector;
  const [qx, qy, qz, qw] = rotation;
  const crossX = qz * y - qy * z;
  const crossY = qx * z - qz * x;
  const crossZ = qy * x - qx * y;
  const result = out ?? [0, 0, 0];
  result[0] = x + 2 * (crossX * qw - qy * crossZ + qz * crossY);
  result[1] = y + 2 * (crossY * qw - qz * crossX + qx * crossZ);
  result[2] = z + 2 * (crossZ * qw - qx * crossY + qy * crossX);
  return result;
}

export function yawRotation(yaw: number): Quat {
  return quat.fromAxisAngle(UP as Vec3, yaw);
}

/** 水平方向对应的偏航角，0 朝 +Z，正值转向 +X。 */
export function yawOf(direction: Readonly<Vec3>): number {
  return Math.atan2(direction[0], direction[2]);
}

export function yawDirection(yaw: number): Vec3 {
  return [Math.sin(yaw), 0, Math.cos(yaw)];
}

export function horizontalDistance(a: Readonly<Vec3>, b: Readonly<Vec3>): number {
  return Math.hypot(a[0] - b[0], a[2] - b[2]);
}

/** 上方向为 up、尽量朝向 forward 的旋转。 */
export function orientation(up: Readonly<Vec3>, forward: Readonly<Vec3>): Quat {
  const y = vec3.normalize(up as Vec3);
  let x = vec3.cross(y, forward as Vec3);
  if (vec3.length(x) < 1e-5) x = vec3.cross(y, Math.abs(y[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]);
  vec3.normalize(x, x);
  const z = vec3.cross(x, y);
  return quat.fromMat([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0]);
}
