import { unrotate, type Vec3, vec3 } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';

/** 让骨头的世界位置正好在 point，父骨头不动。 */
export function placeBone(pose: Pose, bone: number, point: Readonly<Vec3>): void {
  const parent = pose.skeleton.parents[bone];
  const position = parent < 0 ? pose.originPosition : pose.worldPosition[parent];
  const rotation = parent < 0 ? pose.originRotation : pose.worldRotation[parent];
  const local = unrotate(vec3.sub(point as Vec3, position), rotation);
  vec3.sub(local, pose.skeleton.offset[bone], pose.shift[bone]);
  pose.updateBone(bone);
}
