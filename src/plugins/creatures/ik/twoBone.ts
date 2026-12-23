import { clamp } from '../math/scalar.ts';
import { orientation, type Quat, quat, rotate, type Vec3, vec3 } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';

/** 手臂和腿最多伸到全长的几成，留一点弯，肘和膝不会一下子弹直。 */
const STRAIGHTEST = 0.985;

/** 中间的关节（肘、膝）在哪：两段长度定下它在一个圆上，pole 定下在圆的哪一边。 */
export function bendJoint(
  root: Readonly<Vec3>,
  end: Readonly<Vec3>,
  pole: Readonly<Vec3>,
  [a, b]: readonly [number, number],
): Vec3 {
  const reach = vec3.sub(end as Vec3, root as Vec3);
  const distance = clamp(vec3.length(reach), Math.abs(a - b) + 0.01, (a + b) * STRAIGHTEST);
  const along = vec3.normalize(reach);
  const across = vec3.normalize(vec3.addScaled(pole as Vec3, along, -vec3.dot(pole as Vec3, along)));
  const u = (a * a + distance * distance - b * b) / (2 * distance);
  const v = Math.sqrt(Math.max(0, a * a - u * u));
  return vec3.addScaled(vec3.addScaled(root as Vec3, along, u), across, v);
}

/** 用最小的转动让 bone 指向 child 的那一头转到 direction。 */
export function pointBone(pose: Pose, bone: number, child: number, direction: Readonly<Vec3>): void {
  const current = rotate(pose.skeleton.offset[child], pose.worldRotation[bone]);
  const turn = quat.rotationTo(vec3.normalize(current), vec3.normalize(direction as Vec3));
  faceBone(pose, bone, quat.mul(turn, pose.worldRotation[bone]));
  pose.updateBone(child);
}

/**
 * 指向同上，但绕自己拧多少也定死：静止时的左右轴（+X）转到 hinge。
 * 膝盖折到底时大腿和小腿几乎反向，只求最小的转动会突然翻面，腿要用这个。
 */
export function hingeBone(
  pose: Pose,
  bone: number,
  child: number,
  { direction, hinge }: { readonly direction: Readonly<Vec3>; readonly hinge: Readonly<Vec3> },
): void {
  const now = frameAlong(direction, hinge);
  const rest = frameAlong(pose.skeleton.offset[child], [1, 0, 0]);
  faceBone(pose, bone, quat.mul(now, quat.conjugate(rest)));
  pose.updateBone(child);
}

/** +Y 逆着骨头、+X 尽量朝 hinge 的朝向。 */
function frameAlong(direction: Readonly<Vec3>, hinge: Readonly<Vec3>): Quat {
  const up = vec3.negate(vec3.normalize(direction as Vec3));
  return orientation(up, vec3.cross(hinge as Vec3, up));
}

/** 让 bone 的世界朝向正好是 rotation。 */
export function faceBone(pose: Pose, bone: number, rotation: Readonly<Quat>): void {
  const parent = pose.skeleton.parents[bone];
  const parentRotation = parent < 0 ? pose.originRotation : pose.worldRotation[parent];
  quat.normalize(quat.mul(quat.conjugate(parentRotation), rotation as Quat), pose.rotation[bone]);
  pose.updateBone(bone);
}
