import { z } from 'zod';
import { conditionSchema } from './conditions.ts';
import { preySchema } from './prey.ts';
import { HEADINGS } from './steering.ts';

/** 去哪个状态：一个名字，或几个候选按权重抽。候选可以带自己的条件。 */
const destination = z.union([
  z.string(),
  z
    .array(
      z.strictObject({
        to: z.string(),
        weight: z.number().positive().default(1),
        when: conditionSchema.default({}),
      }),
    )
    .min(1),
]);

const transition = z.strictObject({
  when: conditionSchema.default({}),
  to: destination,
  /** 一辈子只触发一次，Boss 换阶段用。 */
  once: z.boolean().default(false),
});

const state = z.strictObject({
  /** 垫在底下的循环站姿。 */
  posture: z.string(),
  /** 进状态时播一次的动作；写几个就随机挑。 */
  enter: z.union([z.string(), z.array(z.string()).min(1)]).optional(),
  /** 持续做的事，`{ "活动名": 参数 }`。 */
  do: z
    .record(z.string(), z.unknown())
    .refine((value) => Object.keys(value).length === 1, '一个状态只做一件事')
    .optional(),
  look: z.enum(['target', 'none']).default('target'),
  /** 给别的规则看的标记。 */
  tags: z.array(z.string()).default([]),
  /** 离开后多少秒内不再进来，随机取。 */
  cooldown: z.tuple([z.number().min(0), z.number().min(0)]).optional(),
  /** 共用冷却的一组，如左冲和右冲；不写就各算各的。 */
  group: z.string().optional(),
  /** 在这个状态里被沸雨淋着，每秒掉多少血。 */
  scald: z.number().min(0).default(0),
  /** 一直开着的特效和强度。 */
  emit: z.record(z.string(), z.number().min(0).max(1)).default({}),
  /** 从上往下看，第一条成立的生效。 */
  next: z.array(transition).default([]),
});

export const behaviorSchema = z.strictObject({
  initial: z.string(),
  /** 小怪出手要排队，一局里最多几只一起上见 `Pacing`；大怪不写。 */
  polite: z.boolean().default(false),
  /** 场上不止一个人时盯谁。 */
  prey: preySchema.default(() => preySchema.parse({})),
  /** 在任何状态里都先看这些。except 列出不受影响的标记。 */
  interrupts: z.array(transition.extend({ except: z.array(z.string()).default([]) })).default([]),
  states: z.record(z.string(), state),
  /**
   * 埋伏完怎么走到该去的地方：借哪个状态的步态，多快，哪边朝前。不埋伏的怪不用写。
   * rouse 是惊动时先进的状态，演完它进场的动作才走：睡着的先醒，趴着的先站起来。
   * arrive 是走到了接着进的状态，不写就从头来过。
   */
  entrance: z
    .strictObject({
      state: z.string(),
      speed: z.number().positive(),
      heading: z.enum(HEADINGS).default('front'),
      rouse: z.string().optional(),
      arrive: z.string().optional(),
    })
    .optional(),
});

export type BehaviorConfig = z.output<typeof behaviorSchema>;
export type StateConfig = z.output<typeof state>;
export type TransitionConfig = z.output<typeof transition>;
