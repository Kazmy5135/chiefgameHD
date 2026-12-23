import { quat } from 'wgpu-matrix';
import { z } from 'zod';

/** 配置文件里反复用到的值类型。 */
export type Triple = [number, number, number];

export const triple = z.tuple([z.number(), z.number(), z.number()]);

/** 颜色：`"#a8603c"`（sRGB）或线性 `[r, g, b]`。读进来一律是线性。 */
export const color: z.ZodType<Triple, string | Triple> = z.union([
  z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, '颜色写成 #rrggbb')
    .transform((hex): Triple => {
      const channel = (start: number): number =>
        srgbToLinear(parseInt(hex.slice(start, start + 2), 16) / 255);
      return [channel(1), channel(3), channel(5)];
    }),
  triple,
]);

/** 旋转：欧拉角，单位度，顺序 XYZ（和 three.js 默认一致，方便从灰模转换）。读进来是四元数。 */
export const rotation = triple.transform(([x, y, z]) => {
  const radians = Math.PI / 180;
  return quat.fromEuler(x * radians, y * radians, z * radians, 'xyz');
});

export function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}
