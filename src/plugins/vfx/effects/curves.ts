import { z } from 'zod';

/** 曲线烘焙成等距采样，显卡上线性插值。与 shaders/lib/layer.wgsl 的 CURVE_SAMPLES 一致。 */
export const CURVE_SAMPLES = 16;

/** 随寿命变化的数值：`[[寿命 0–1, 值], ...]`，中间线性插值；写成一个数表示不变。 */
export const curve = z.union([
  z.number().transform((value): CurveKey[] => [[0, value]]),
  z
    .array(z.tuple([z.number().min(0).max(1), z.number()]))
    .min(1)
    .refine((keys) => keys.every(([t], i) => i === 0 || t > keys[i - 1][0]), '曲线的时间要递增'),
]);

export type CurveKey = [time: number, value: number];

export function sampleCurve(keys: readonly CurveKey[], time: number): number {
  const next = keys.findIndex(([t]) => t > time);
  if (next === 0) return keys[0][1];
  if (next < 0) return keys[keys.length - 1][1];
  const [[t0, v0], [t1, v1]] = [keys[next - 1], keys[next]];
  return v0 + ((v1 - v0) * (time - t0)) / (t1 - t0);
}

/** 几条曲线交错写进 vec4 数组：第 i 条占第 i 个分量。 */
export function bakeCurves(curves: readonly (readonly CurveKey[])[]): Float32Array {
  const baked = new Float32Array(CURVE_SAMPLES * 4);
  curves.forEach((keys, channel) => {
    for (let i = 0; i < CURVE_SAMPLES; i++) {
      baked[i * 4 + channel] = sampleCurve(keys, i / (CURVE_SAMPLES - 1));
    }
  });
  return baked;
}
