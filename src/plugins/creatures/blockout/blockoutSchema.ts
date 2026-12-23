import { triple } from '#engine';
import { z } from 'zod';

const shape = z.discriminatedUnion('kind', [
  /** 从骨头原点伸到 to 的一段，两头粗细不同。to 是模型空间的绝对位置。 */
  z.strictObject({
    kind: z.literal('limb'),
    to: triple,
    radius: z.number(),
    tip: z.number(),
    sides: z.int().min(3).default(6),
  }),
  /** center 相对骨头原点；turn 是绕自己中心转的欧拉角，度。 */
  z.strictObject({
    kind: z.literal('box'),
    center: triple.default([0, 0, 0]),
    size: triple,
    turn: triple.default([0, 0, 0]),
  }),
  /** 半个扁球，底面在 center。 */
  z.strictObject({
    kind: z.literal('dome'),
    center: triple.default([0, 0, 0]),
    radius: z.number(),
    height: z.number(),
  }),
]);

const bone = z.strictObject({
  parent: z.string().optional(),
  /** 关节在模型空间的绝对位置，静止姿态，米。 */
  at: triple,
  shapes: z.array(shape).default([]),
  material: z.string().default('iron'),
});

/**
 * 方块骨架：正式模型没到之前替它站位，关节位置和正式模型对成一份。
 * 名字带 `_l` 的自动生成右侧。父骨头要写在前面。
 */
export const blockoutSchema = z.strictObject({ name: z.string(), bones: z.record(z.string(), bone) });

export type BlockoutConfig = z.input<typeof blockoutSchema>;
export type BlockoutShape = z.output<typeof shape>;
