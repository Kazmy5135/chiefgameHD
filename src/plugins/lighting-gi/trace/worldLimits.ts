/** 离原点比这还远的不可能是场景里的东西，米。 */
const FARTHEST = 1e5;

/** 骨骼动画算坏时，位置会是非数、无穷大，或者大得离谱。 */
export function isInWorld(values: Float32Array): boolean {
  return values.every((value) => Math.abs(value) < FARTHEST);
}
