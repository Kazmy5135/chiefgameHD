import { triple } from '#engine';
import { z } from 'zod';
import { EASING_NAMES } from '../math/easing.ts';

/** 某个通道此刻的值在范围里才算数：关掉的阀不喷。 */
const gate = z.strictObject({
  channel: z.string(),
  min: z.number().default(-Infinity),
  max: z.number().default(Infinity),
});

const window = { from: z.number().min(0), to: z.number().min(0), gate: gate.optional() };

/** 打人的球，跟着骨头走。 */
const hit = z.strictObject({
  ...window,
  /** 带 `*` 就是一串球，一整条腕扫过去都打人。 */
  bone: z.string(),
  /** 相对骨头的位置，模型轴，米。 */
  offset: triple.default([0, 0, 0]),
  /** 落到这个位置正下方的地上：倒水、滴落。 */
  drop: z.boolean().default(false),
  radius: z.number().positive(),
  damage: z.number().min(0),
  /** 推开的速度，米/秒；方向是从怪物指向目标，up 是向上的分量。 */
  push: z.number().default(0),
  up: z.number().default(0),
  /** 伤害种类，给受击方决定反应：挤压、撞、烫、钻。 */
  kind: z.string(),
  /** 打中后抓在这根骨头上不放，直到动作发出 `release` 信号或行为离开带 `holding` 标记的状态。 */
  hold: z.boolean().default(false),
  /** 持续伤害：对同一个人每隔多少秒算一次；不写就一招只算一次。 */
  repeat: z.number().positive().optional(),
});

/** 打之前给人看的危险范围：一个圆；写了 end 就是从 offset 到 end 的一条。 */
const warning = z.strictObject({
  ...window,
  /** 跟着哪根骨头，不写就是整只怪；写了 tentacle 就画在那条触腕的落点上。 */
  bone: z.string().optional(),
  tentacle: z.string().optional(),
  drop: z.boolean().default(false),
  /** 范围中心相对它的位置，模型轴，米。 */
  offset: triple.default([0, 0, 0]),
  end: triple.optional(),
  radius: z.number().positive(),
});

const emission = z.strictObject({
  ...window,
  emitter: z.string(),
  strength: z.number().min(0).max(1).default(1),
});

const key = z.strictObject({
  at: z.number().min(0),
  /** 怎么到这个姿态。默认 auto：顺滑经过，不停顿。 */
  ease: z.enum(['auto', ...EASING_NAMES]).default('auto'),
  /** 通道名（可带 *）到值。没写的通道保持底下的站姿。 */
  pose: z.record(z.string(), z.number()),
});

const authored = z.strictObject({
  /** 秒。 */
  duration: z.number().positive(),
  /** 循环的动作当站姿用，单次的动作叠在站姿上。 */
  loop: z.boolean().default(false),
  /** 切进来用多久消化姿态差，秒。 */
  blend: z.number().min(0).default(0.25),
  /** 每次播放快慢的随机出入，比例。 */
  variation: z.number().min(0).max(0.5).default(0.06),
  keys: z.array(key).default([]),
  /** 匹配到多个通道时，后一个比前一个晚多少秒。 */
  stagger: z.record(z.string(), z.number()).default({}),
  hits: z.array(hit).default([]),
  warnings: z.array(warning).default([]),
  emit: z.array(emission).default([]),
  /** 到点发一个名字给行为和外部：脱手、起跳、钻透。 */
  signals: z.array(z.strictObject({ at: z.number().min(0), name: z.string() })).default([]),
});

/** 左右反过来的同一个动作。 */
const mirrored = z.strictObject({ mirrorOf: z.string() });

export const motionsSchema = z.record(z.string(), z.union([authored, mirrored]));

export type MotionConfig = z.output<typeof authored>;
export type Gate = z.output<typeof gate>;
export type HitWindow = z.output<typeof hit>;
export type WarningWindow = z.output<typeof warning>;
export type MotionsConfig = z.output<typeof motionsSchema>;
