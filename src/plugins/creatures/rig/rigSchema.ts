import { triple } from '#engine';
import { z } from 'zod';
import { tentacleSchema } from '../modules/tentacleSchema.ts';

const range = z.tuple([z.number(), z.number()]).refine(([min, max]) => min <= max, '范围要从小到大');

/**
 * 一个自由度，名字写成「部件.动作」。转动用度、平移用米，轴都按静止姿态下的模型轴写。
 * 名字带 `_l` 的会自动生成右侧的一份：正值在两侧含义相同（都往外、都张开）。
 */
const dof = z
  .strictObject({
    bone: z.string(),
    rotate: triple.optional(),
    move: triple.optional(),
    /** 写 true：通道值是胀了多少，0.2 就是大两成，子骨头一起胀。 */
    scale: z.literal(true).optional(),
    range,
    /** 通道给的是转速（度/秒），角度自己累加：钻头、打滚。转速归零后停到最近的整圈。 */
    rate: z.boolean().default(false),
    spring: z.string().default('default'),
    /** 动作传到这里晚多少秒。同一条肢体从根到尖逐节加 0.03 到 0.08。 */
    delay: z.number().min(0).default(0),
  })
  .refine(
    ({ rotate, move, scale }) => [rotate, move, scale].filter((value) => value !== undefined).length === 1,
    'rotate、move、scale 写且只写一个',
  );

/** 一个通道带着几根骨头一起到位：收嘴、握拳。写的是通道到 1 时每根骨头离静止多远，中间按比例。 */
const shape = z.strictObject({
  rest: z.number().min(0).max(1).default(0),
  spring: z.string().default('default'),
  /** 先转再挪，轴都按静止姿态的模型轴写；左右两侧都要写全。 */
  bones: z.record(
    z.string(),
    z.strictObject({
      axis: triple.default([1, 0, 0]),
      degrees: z.number().default(0),
      move: triple.default([0, 0, 0]),
    }),
  ),
});

/** 一根骨头总共能歪多少度：里头的东西不撞上外面的骨架。几个自由度叠起来也算在内。 */
const cone = z.strictObject({
  /** 量它歪了多少的轴，静止姿态下的模型轴；绕这根轴转不受限。 */
  axis: triple.default([0, 1, 0]),
  /** 上限跟着哪个通道变，如胀得越大越不能歪；不写就不变。 */
  by: z.string().optional(),
  /** 通道值从小到大，各自能歪多少度，中间按比例。 */
  limits: z.array(z.tuple([z.number(), z.number().positive()])).min(1),
});

const spring = z.strictObject({
  frequency: z.number().positive(),
  damping: z.number().positive(),
  response: z.number().default(0),
});

/**
 * 一条腿：第一根骨头绕 axis 摆动，带着整条腿所在的平面转；其余关节都是这个平面里的铰链。
 * 虫类的腿 axis 朝上，摆动正值往前；兽和人的腿 axis 朝前，摆动正值往里收。
 */
const legType = z.strictObject({
  axis: triple.default([0, 1, 0]),
  swivel: range,
  /**
   * 铰链范围，度。第一个是第一段与水平（虫）或竖直（兽）方向的夹角，
   * 后面的是相对上一段弯了多少。
   */
  hinges: z.array(range).min(1),
  /** 脚够得着时，末节尽量保持的朝向，度；与 hinges 第一个同一种量法。 */
  tipAngle: z.number(),
  /** 脚能从根部底下收到另一侧去：灯笼肋合拢时梢都聚在正中。 */
  inward: z.boolean().default(false),
});

const leg = z.strictObject({
  type: z.string().default('default'),
  swivel: z.string(),
  hinges: z.array(z.string()).min(1),
  foot: z.string(),
  /** 在步态周期里的位置，0–1。 */
  phase: z.number().min(0).max(1),
});

/** 把一根骨头对准目标：算出要转的角度，按 weight 通道加到两个自由度上。 */
const aim = z.strictObject({
  bone: z.string(),
  yaw: z.string(),
  pitch: z.string(),
  weight: z.string(),
  /** 静止时朝哪，两个自由度的轴要和它垂直：长在侧面、斜着看的眼睛用。 */
  facing: triple.default([0, 0, 1]),
  /** 目标偏离多少度才重新对准。眼睛是一跳一跳看的，不是粘着转。 */
  deadZone: z.number().min(0).default(0),
  /** 没东西可看时左右、上下随便瞟的幅度，度。 */
  glance: z.tuple([z.number(), z.number()]).default([0, 0]),
});

/** 被动甩的多节链条：尾巴、挂件、软管。会自己发力的用 tentacles。 */
const chain = z.strictObject({
  bones: z.array(z.string()).min(1),
  /** 末端标记节点。 */
  tip: z.string(),
  /** 每节相对上一节最多弯多少度。 */
  maxBend: z.number().positive(),
  /** 回到动作给定形状的力度，赫兹。 */
  stiffness: z.number().min(0),
  damping: z.number().min(0),
  gravity: z.number().default(0),
  /** 末端被拉向注视目标的力度，0–1，读这个通道。 */
  reach: z.string().optional(),
});

/** 手抓住自己身上的一处（手轮、环缝的边），抓点动手就跟着动。朝向都按静止姿态的模型轴写。 */
const grasp = z.strictObject({
  /** 上臂、前臂、手。 */
  arm: z.tuple([z.string(), z.string(), z.string()]),
  /** 手心相对手骨头的位置。 */
  palm: triple,
  /** 抓哪根骨头，抓点相对它的位置。 */
  on: z.string(),
  at: triple,
  /** 抓住时手心朝哪、手指往哪伸，跟着被抓的骨头转。 */
  palmDirection: triple,
  fingerDirection: triple,
  /** 肘往哪边弯，跟着整只怪转。 */
  elbowDirection: triple,
  /** 0 完全听动作的，1 手心正好贴住。 */
  weight: z.string(),
});

export const rigSchema = z.strictObject({
  springs: z.record(z.string(), spring),
  dofs: z.record(z.string(), dof),
  shapes: z.record(z.string(), shape).default({}),
  /** 按骨头写。 */
  cones: z.record(z.string(), cone).default({}),
  /** 不直接连骨头的通道：权重、强度、身体移动速度等。 */
  params: z
    .record(
      z.string(),
      z.strictObject({ range, rest: z.number().default(0), spring: z.string().default('default') }),
    )
    .default({}),
  legTypes: z.record(z.string(), legType).default({}),
  legs: z.record(z.string(), leg).default({}),
  aims: z.record(z.string(), aim).default({}),
  chains: z.record(z.string(), chain).default({}),
  grasps: z.record(z.string(), grasp).default({}),
  tentacles: z.record(z.string(), tentacleSchema).default({}),
});

export type RigConfig = z.output<typeof rigSchema>;
export type ConeConfig = z.output<typeof cone>;
export type LegConfig = z.output<typeof leg>;
export type LegType = z.output<typeof legType>;
export type AimConfig = z.output<typeof aim>;
export type ChainConfig = z.output<typeof chain>;
export type GraspConfig = z.output<typeof grasp>;
