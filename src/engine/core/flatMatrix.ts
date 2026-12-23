/**
 * 挨着放在一个大数组里的 4×4 矩阵（按列存）。一帧要算几千根骨头，
 * 直接按下标读写，不为每根骨头切子数组、建临时矩阵。
 */

/** out[o] = a[ao] × b[bo]，都是仿射矩阵；out 可以就是 b。 */
export function multiplyAffine(
  a: Float32Array,
  ao: number,
  b: Float32Array,
  bo: number,
  out: Float32Array,
  o: number,
): void {
  for (let column = 0; column < 16; column += 4) {
    const x = b[bo + column];
    const y = b[bo + column + 1];
    const z = b[bo + column + 2];
    const w = column === 12 ? 1 : 0;
    out[o + column] = a[ao] * x + a[ao + 4] * y + a[ao + 8] * z + a[ao + 12] * w;
    out[o + column + 1] = a[ao + 1] * x + a[ao + 5] * y + a[ao + 9] * z + a[ao + 13] * w;
    out[o + column + 2] = a[ao + 2] * x + a[ao + 6] * y + a[ao + 10] * z + a[ao + 14] * w;
    out[o + column + 3] = w;
  }
}

/** 第 index 个节点的平移 × 旋转 × 缩放，写到 out[o]。 */
export function composeTransform(
  translation: Float32Array,
  rotation: Float32Array,
  scale: Float32Array,
  index: number,
  out: Float32Array,
  o: number,
): void {
  const [t, r] = [index * 3, index * 4];
  const [x, y, z, w] = [rotation[r], rotation[r + 1], rotation[r + 2], rotation[r + 3]];
  const [sx, sy, sz] = [scale[t], scale[t + 1], scale[t + 2]];
  out[o] = (1 - 2 * (y * y + z * z)) * sx;
  out[o + 1] = 2 * (x * y + z * w) * sx;
  out[o + 2] = 2 * (x * z - y * w) * sx;
  out[o + 3] = 0;
  out[o + 4] = 2 * (x * y - z * w) * sy;
  out[o + 5] = (1 - 2 * (x * x + z * z)) * sy;
  out[o + 6] = 2 * (y * z + x * w) * sy;
  out[o + 7] = 0;
  out[o + 8] = 2 * (x * z + y * w) * sz;
  out[o + 9] = 2 * (y * z - x * w) * sz;
  out[o + 10] = (1 - 2 * (x * x + y * y)) * sz;
  out[o + 11] = 0;
  out[o + 12] = translation[t];
  out[o + 13] = translation[t + 1];
  out[o + 14] = translation[t + 2];
  out[o + 15] = 1;
}
