import { mat4, quat, vec3 } from 'wgpu-matrix';
import type { AnimationChannel, AnimationClip, ModelAsset, Skin } from '../assets/model.ts';

/** 一个模型全部节点的局部变换。动画写它，IK 改它，最后变成矩阵。 */
export interface Pose {
  readonly translation: Float32Array;
  readonly rotation: Float32Array;
  readonly scale: Float32Array;
}

const COMPONENTS = { translation: 3, rotation: 4, scale: 3 } as const;

export function createRestPose({ nodes }: ModelAsset): Pose {
  const collect = (path: keyof Pose): Float32Array =>
    Float32Array.from(nodes.flatMap((node) => Array.from(node[path])));
  return { translation: collect('translation'), rotation: collect('rotation'), scale: collect('scale') };
}

export function copyPose(from: Pose, to: Pose): void {
  to.translation.set(from.translation);
  to.rotation.set(from.rotation);
  to.scale.set(from.scale);
}

/** 把动画在某一时刻的姿态写进 pose；动画没碰的节点不变。 */
export function sampleClip(clip: AnimationClip, time: number, pose: Pose): void {
  for (const channel of clip.channels) sampleChannel(channel, time, pose);
}

function sampleChannel(channel: AnimationChannel, time: number, pose: Pose): void {
  const { times, values, path, node, interpolation } = channel;
  const size = COMPONENTS[path];
  const next = upperBound(times, time);
  const previous = Math.max(0, next - 1);
  const last = Math.min(next, times.length - 1);
  const span = times[last] - times[previous];
  const isBlended = interpolation === 'LINEAR' && span > 0;
  const t = isBlended ? Math.min(1, Math.max(0, (time - times[previous]) / span)) : 0;
  const read = (key: number): number[] => Array.from({ length: size }, (_, i) => values[key * size + i]);
  const target = pose[path].subarray(node * size, (node + 1) * size);
  mixInto(path, read(previous), read(last), t, target);
}

/** 第一个大于 time 的关键帧。 */
function upperBound(times: ArrayLike<number>, time: number): number {
  let [low, high] = [0, times.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (times[middle] <= time) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** pose = mix(from, pose, weight)，用于切换动作时过渡。 */
export function blendFrom(from: Pose, pose: Pose, weight: number): void {
  for (const path of ['translation', 'rotation', 'scale'] as const) {
    const size = COMPONENTS[path];
    for (let i = 0; i < pose[path].length; i += size) {
      const target = pose[path].subarray(i, i + size);
      mixInto(path, from[path].subarray(i, i + size), target, weight, target);
    }
  }
}

function mixInto(
  path: keyof Pose,
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  t: number,
  out: Float32Array,
): void {
  if (path === 'rotation') quat.slerp(a as number[], b as number[], t, out);
  else vec3.lerp(a as number[], b as number[], t, out);
}

/** 由局部变换算出每个节点在模型空间的矩阵，连续存放，每个 16 个数。 */
export function computeGlobals({ nodes }: ModelAsset, pose: Pose, globals: Float32Array): void {
  nodes.forEach(({ parent }, i) => {
    const local = mat4.fromQuat(pose.rotation.subarray(i * 4, i * 4 + 4));
    mat4.scale(local, pose.scale.subarray(i * 3, i * 3 + 3), local);
    mat4.setTranslation(local, pose.translation.subarray(i * 3, i * 3 + 3), local);
    const global = globals.subarray(i * 16, i * 16 + 16);
    if (parent < 0) global.set(local);
    else mat4.multiply(globals.subarray(parent * 16, parent * 16 + 16), local, global);
  });
}

/** 蒙皮矩阵 = 骨头的模型空间矩阵 × 逆绑定矩阵。 */
export function computePalette(skin: Skin, globals: Float32Array, palette: Float32Array): void {
  skin.joints.forEach((joint, i) => {
    mat4.multiply(
      globals.subarray(joint * 16, joint * 16 + 16),
      skin.inverseBindMatrices.subarray(i * 16, i * 16 + 16),
      palette.subarray(i * 16, i * 16 + 16),
    );
  });
}
