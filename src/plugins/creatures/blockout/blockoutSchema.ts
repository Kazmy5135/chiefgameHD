import { triple } from '#engine';
import { z } from 'zod';

/** 不写就用骨头的材质。 */
const material = z.string().optional();

const shape = z.discriminatedUnion('kind', [
  /** 从骨头原点（加 from）伸到 to 的一段，两头粗细不同。to 是模型空间的绝对位置。 */
  z.strictObject({
    kind: z.literal('limb'),
    from: triple.default([0, 0, 0]),
    to: triple,
    radius: z.number(),
    tip: z.number(),
    sides: z.int().min(3).default(6),
    material,
  }),
  /** center 相对骨头原点；turn 是绕自己中心转的欧拉角，度。 */
  z.strictObject({
    kind: z.literal('box'),
    center: triple.default([0, 0, 0]),
    size: triple,
    turn: triple.default([0, 0, 0]),
    material,
  }),
  /** 椭球，size 是三个方向的半径。 */
  z.strictObject({ kind: z.literal('ball'), center: triple.default([0, 0, 0]), size: triple, material }),
  /** 半个扁球，底面在 center。 */
  z.strictObject({
    kind: z.literal('dome'),
    center: triple.default([0, 0, 0]),
    radius: z.number(),
    height: z.number(),
    material,
  }),
]);

const bone = z.strictObject({
  parent: z.string().optional(),
  /** 关节在模型空间的绝对位置，静止姿态，米。 */
  at: triple,
  shapes: z.array(shape).default([]),
  material: z.string().default('iron'),
});

/** 一串骨头：`neck` 展开成 neck_01、neck_02 … 和末端节点 neck_tip。 */
const chain = z.strictObject({
  parent: z.string().optional(),
  at: triple,
  to: triple,
  count: z.int().positive(),
  /** 每节比上一节短多少倍；梢部的节短，才卷得紧。 */
  taper: z.number().positive().default(1),
  /** 根和梢的半径。 */
  radius: z.tuple([z.number(), z.number()]),
  material: z.string().default('horn'),
  /** 腹面朝哪，画成浅色，看得出有没有拧过来。 */
  belly: triple.optional(),
});

/**
 * 方块骨架：正式模型没到之前替它站位，关节位置和正式模型对成一份。
 * 名字带 `_l` 的自动生成右侧。父骨头要写在前面。
 */
export const blockoutSchema = z.strictObject({
  name: z.string(),
  bones: z.record(z.string(), z.union([bone, chain])),
});

export type BlockoutConfig = z.input<typeof blockoutSchema>;
export type BlockoutBone = z.output<typeof bone>;
export type BlockoutChain = z.output<typeof chain>;
export type BlockoutShape = z.output<typeof shape>;
