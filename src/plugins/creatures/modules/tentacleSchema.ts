import { triple } from '#engine';
import { z } from 'zod';

const taper = z.tuple([z.number().min(0), z.number().min(0)]);

/**
 * 一条会自己发力的长条：触腕、颈链、管身。成对的值是「根 → 梢」。
 * 名字带 `_l` 的自动生成右侧。
 */
export const tentacleSchema = z.strictObject({
  /** 骨头名的前缀和节数：`arm_l1` 加 14 就是 arm_l1_01 到 arm_l1_14，末端节点叫 arm_l1_tip。 */
  bones: z.string(),
  count: z.int().positive(),
  /** 每节比上一节晚多少秒，设计稿要 0.03 到 0.08。通道 lag 可以临时放大缩小。 */
  lag: z.number().min(0).default(0.05),
  stiffness: taper,
  damping: z.number().min(0),
  drag: z.number().min(0).default(0.6),
  /** 每节最多弯多少度。 */
  maxBend: taper,
  /** 每节绕自己最多拧多少度。节短、肉厚的要小，不然蒙皮会拧成麻花。 */
  maxTwist: z.number().min(0).default(16),
  /** 半径，米。 */
  radius: taper,
  belly: triple.default([0, -1, 0]),
  spring: z.string().default('default'),
  /** 从根传到梢的波：几秒一个来回（范围内随机，几条腕才不同步），整条上同时有几个波。 */
  wave: z
    .strictObject({ period: z.tuple([z.number().positive(), z.number().positive()]), count: z.number() })
    .default({ period: [4, 6], count: 0.8 }),
  /** 末尾几节用来缠东西；0 就是只能碰不能缠。 */
  coil: z.int().min(0).default(0),
  /** 对付谁：focus 是怪物正盯着的，farthest 是离得最远的那个。 */
  target: z.enum(['focus', 'farthest']).default('focus'),
  /** 缠的时候当对方有多粗，米；不写用对方的占地半径。缠腿就写细一点。 */
  post: z.number().positive().optional(),
  /** 会抓着场景里的东西：抓哪一类抓点，在身体的哪个方向上找，偏了多远就换一处抓。 */
  grip: z.strictObject({ kind: z.string(), at: triple, stride: z.number().positive().default(2) }).optional(),
});

export type TentacleConfig = z.output<typeof tentacleSchema>;

interface TentacleChannel {
  readonly name: string;
  readonly min: number;
  readonly max: number;
  readonly rest: number;
}

/**
 * 每条触腕自带的通道，`<名字>.` 开头。角度用度。
 * 左右两侧同义：yaw 和 side 的正值都是往前。正中的那条，正值往左。
 */
export const TENTACLE_CHANNELS = [
  /** 根部伸出去的方向：绕竖轴、仰角（90 朝上，-90 朝下）。 */
  { name: 'yaw', min: -270, max: 270, rest: 0 },
  { name: 'pitch', min: -200, max: 200, rest: 0 },
  /** 根段、中段、梢段一共往背面（上、外）弯多少，负值往腹面卷。 */
  { name: 'bend_a', min: -400, max: 400, rest: 0 },
  { name: 'bend_b', min: -400, max: 400, rest: 0 },
  { name: 'bend_c', min: -600, max: 600, rest: 0 },
  /** 同上，往侧面弯。 */
  { name: 'side_a', min: -400, max: 400, rest: 0 },
  { name: 'side_b', min: -400, max: 400, rest: 0 },
  { name: 'side_c', min: -600, max: 600, rest: 0 },
  /** 波的幅度，度。 */
  { name: 'wave', min: 0, max: 40, rest: 0 },
  /** 0 有力气，1 瘫软。 */
  { name: 'limp', min: 0, max: 1, rest: 0 },
  /** 每节滞后的倍数：甩的时候大，砸的时候小。 */
  { name: 'lag', min: 0, max: 3, rest: 1 },
  /** 肌肉绷紧几倍：砸下去的一瞬间整条是硬的，跟得上；平时 1。 */
  { name: 'tense', min: 0.5, max: 5, rest: 1 },
  { name: 'stretch', min: 0.3, max: 1.3, rest: 1 },
  /** 梢部去够目标几成。落点用下面三个量绕着目标给：turn 0 在怪物这一侧，180 在他背后。 */
  { name: 'reach', min: 0, max: 1, rest: 0 },
  { name: 'turn', min: -360, max: 360, rest: 0 },
  { name: 'dist', min: -4, max: 20, rest: 0 },
  { name: 'height', min: -4, max: 15, rest: 0 },
  /** 用哪一节去够：0 是缠东西的那节，1 是梢尖。 */
  { name: 'tip', min: 0, max: 1, rest: 0 },
  /** 过了一半就不再跟着目标挪，让人躲得开。 */
  { name: 'lock', min: 0, max: 1, rest: 0 },
  /** 末尾几节贴着目标绕上去几成。 */
  { name: 'wrap', min: 0, max: 1, rest: 0 },
  /** 过了一半就去抓场景里的抓点。 */
  { name: 'grip', min: 0, max: 1, rest: 0 },
] as const satisfies readonly TentacleChannel[];

/** 这些通道的快慢由动作自己定，不再过一遍弹簧。 */
export const TENTACLE_DIRECT: readonly string[] = ['lock', 'reach', 'tip', 'wrap', 'tense'];

export type TentacleChannelName = (typeof TENTACLE_CHANNELS)[number]['name'];

/** 正中那条镜像时要反号的通道。 */
export const TENTACLE_ANTISYMMETRIC: readonly TentacleChannelName[] = [
  'yaw',
  'side_a',
  'side_b',
  'side_c',
  'turn',
];

export function boneNames({ bones, count }: Pick<TentacleConfig, 'bones' | 'count'>): string[] {
  return Array.from({ length: count }, (_, i) => `${bones}_${String(i + 1).padStart(2, '0')}`);
}

export const tipName = ({ bones }: Pick<TentacleConfig, 'bones'>): string => `${bones}_tip`;
