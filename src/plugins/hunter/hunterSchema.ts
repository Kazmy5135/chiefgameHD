import { triple } from '#engine';
import { z } from 'zod';
import { bumpersSchema, dragSchema, lifeSchema, recoilSchema } from '../creatures/kit.ts';
import { strideSchema } from './stride/strideSchema.ts';

const window = z.tuple([z.number().min(0), z.number().min(0)]).refine(([from, to]) => from <= to);

/** 一个动作的时间表，秒。玩法照它判定，姿态照它播，两边用同一份。 */
const action = z.strictObject({
  duration: z.number().positive(),
  /** 按住期间反复播，如蓄力。 */
  loop: z.boolean().default(false),
  /** 打中判定开着的时间。 */
  hit: window.optional(),
  /** 从几秒起能接下一招；能被翻滚、走动打断。不写就要等播完。 */
  next: z.number().optional(),
  cancel: z.number().optional(),
  /** 还能跟着镜头转身的时间。 */
  turn: window.optional(),
  /** 翻滚时打不着的时间。 */
  safe: window.optional(),
  /** 钩子脱手、东西放下；东西上肩。 */
  release: z.number().optional(),
  grab: z.number().optional(),
  /** 只动上半身，腿照常走。 */
  upper: z.boolean().default(false),
  /** 动作自带的位移：朝前多快，米/秒，负的往后。由玩法来走，脚步照实际速度迈。 */
  move: z
    .array(z.strictObject({ from: z.number().min(0), to: z.number().min(0), speed: z.number() }))
    .default([]),
});

export const actionsSchema = z.record(z.string(), action);
export type HunterAction = z.output<typeof action>;
export type HunterActions = z.output<typeof actionsSchema>;

/** 手上在干什么，各用哪套姿势。走和跑按速度混，节拍跟着脚。 */
const posture = z.strictObject({
  stand: z.string(),
  walk: z.string().optional(),
  run: z.string().optional(),
});

export const hunterSchema = z.strictObject({
  name: z.string(),
  blockout: z.string(),
  rig: z.string(),
  motions: z.string(),
  actions: z.string(),
  postures: z.record(z.string(), posture),
  /** 走、跑的姿势各在什么速度最足，米/秒。 */
  walkSpeed: z.number().positive(),
  runSpeed: z.number().positive(),
  /** 走和跑两套架势换过去要几秒：武器上肩、下肩得有个过程。 */
  gaitBlend: z.number().positive(),
  /** 盖在平常姿势上的一层，强度是这个状态量：淋雨抬手挡。做动作时让开。 */
  overlays: z.array(z.strictObject({ motion: z.string(), by: z.enum(['wet', 'tired']) })).default([]),
  /** 累到头时呼吸加深几倍。 */
  tiredBreath: z.number().min(0).default(0),
  stride: strideSchema,
  foot: z.strictObject({
    /** 脚跟着地点在脚掌弯折处后面多远，米。 */
    heel: z.number().positive(),
    /** 脚尖在脚掌弯折处前面多远，米。 */
    tip: z.number().positive(),
    /** 够不着时最多自己抬脚跟多少度。 */
    rise: z.number().min(0),
  }),
  /** 重心。 */
  weight: z.strictObject({
    /** 每 1 米/秒² 往加速的方向倾多少度；起步前倾，急停后仰。 */
    lean: z.number(),
    /** 每 1 米/秒 往走的方向倾多少度。 */
    pace: z.number(),
    /** 拐弯时往里倾：每 1 米/秒² 向心加速度多少度。 */
    bank: z.number(),
    /** 落脚一沉多快，米/秒。 */
    footfall: z.number().min(0),
    frequency: z.number().positive(),
    damping: z.number().positive(),
    /** 重心往踩着的脚挪几成。 */
    shift: z.number().min(0).max(1),
    /** 横着走时胯往走的方向拧多少度，最多。 */
    hips: z.number().min(0),
  }),
  /** 画面上的朝向追真实朝向有多快，1/秒；上身先转几成。 */
  turn: z.strictObject({ rate: z.number().positive(), lead: z.number().min(0) }),
  /** 躺下、打滚时身上不能插进地里的几处。 */
  bumpers: bumpersSchema,
  life: z.array(lifeSchema).default([]),
  drag: z.array(dragSchema).default([]),
  recoil: z.array(recoilSchema).default([]),
  /** 手腕扭转分给前臂正中那根骨头几成。 */
  twists: z.array(z.strictObject({ bone: z.string(), channel: z.string(), axis: triple, share: z.number() })),
  /** 拖在地上的链子。 */
  chain: z.strictObject({
    bones: z.string(),
    count: z.int().positive(),
    radius: z.number().positive(),
    maxBend: z.number().positive(),
    drag: z.number().min(0),
  }),
  /** 收起来的武器：通道到 1 时挂到另一个节点上，再转多少度。 */
  stow: z
    .array(z.strictObject({ bone: z.string(), at: z.string(), by: z.string(), turn: triple }))
    .default([]),
  /** 甩出去以后手上不画的那一件。 */
  thrown: z.string(),
  /** 腾出来的那只手扶住另一件武器的柄：通道是扶几成，at 是扶在哪，相对那件武器。 */
  support: z.strictObject({
    arm: z.enum(['l', 'r']),
    on: z.string(),
    at: triple,
    by: z.string(),
  }),
  /** 转头分几成给脖子：全靠头转，脖子侧面会拧破。 */
  neck: z.array(z.strictObject({ from: z.string(), to: z.string(), share: z.number().min(0).max(1) })),
  /** 够场景里的把手：手臂三节、拳心，和手肘往哪边。 */
  reach: z.strictObject({
    weight: z.string(),
    arms: z.record(
      z.enum(['l', 'r']),
      z.strictObject({
        bones: z.tuple([z.string(), z.string(), z.string()]),
        /** 握在手里的东西，它在的地方就是拳心。 */
        grip: z.string(),
        elbow: triple,
      }),
    ),
  }),
});

export type HunterConfig = z.output<typeof hunterSchema>;
