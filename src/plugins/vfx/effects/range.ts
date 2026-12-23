import { z } from 'zod';

/** `[最小, 最大]`，每个粒子随机取；写成一个数表示固定。 */
export const range = z.union([
  z.number().transform((value): [number, number] => [value, value]),
  z.tuple([z.number(), z.number()]).refine(([min, max]) => min <= max, '范围要从小到大'),
]);
