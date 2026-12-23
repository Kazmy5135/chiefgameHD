import { color, triple } from '#engine';
import { z } from 'zod';
import { FOOTINGS } from '../emitters/footing.ts';
import { appearanceSchema } from './appearanceSchema.ts';
import { effectLightSchema } from './lightSchema.ts';
import { range } from './range.ts';

/**
 * 一种特效 = 若干层，每层 = 发射 + 运动 + 外观。三部分各自独立，可以写在层里，
 * 也可以写成 content/effects/ 下的路径，让多种特效共用（`"motion": "effects/motions/steam_jet"`）。
 * 外观的格式在 appearanceSchema.ts。除了层，特效还能带灯；只有灯没有层也行。
 */

const shape = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('sphere'), radius: z.number().min(0) }),
  /** 圆盘或圆环，平躺在发射器的 XZ 平面上。 */
  z.strictObject({ type: z.literal('disc'), radius: z.number().min(0), inner: z.number().min(0).default(0) }),
  z.strictObject({ type: z.literal('box'), size: triple }),
  /** 朝 +Y 的半球面，只在面上；配合实体的缩放可以压扁，用于穹顶、锅盖。 */
  z.strictObject({ type: z.literal('dome'), radius: z.number().min(0) }),
]);

export const emissionSchema = z.strictObject({
  shape: shape.default({ type: 'sphere', radius: 0 }),
  /** 每秒多少个。 */
  rate: z.number().min(0).default(0),
  /** 从发射器开启算起，到点一次放出一批。 */
  bursts: z
    .array(z.strictObject({ time: z.number().min(0), count: z.number().int().positive() }))
    .default([]),
  /** 一直保持这么多个、不会老死的粒子，用于灯火。 */
  sustain: z.number().int().min(0).default(0),
  /** 连续发射持续多少秒；不写就一直发。 */
  duration: z.number().positive().optional(),
  life: range,
  /** 朝哪喷：axis 沿发射器 +Y；outward 从中心朝出生点，圆盘就是贴着平面往四周推开。 */
  aim: z.enum(['axis', 'outward']).default('axis'),
  /** 初速，米/秒。 */
  speed: range.default([0, 0]),
  /** 偏离上面那个方向的最大角度，度；180 是四面八方。 */
  spread: z.number().min(0).max(180).default(0),
  /** 带上发射器自身速度的比例。 */
  inheritVelocity: z.number().default(0),
  /** 一阵一阵地喷：amount 是起伏幅度，period 是大致周期（秒）。初速和发射量一起变。 */
  gust: z
    .strictObject({ amount: z.number().min(0).max(1), period: z.number().positive() })
    .default({ amount: 0, period: 1 }),
  /**
   * 发射量跟着天气走：influence 为 1 完全由它决定，0 不受影响，-1 反过来，满了就不喷（湿了扬不起灰）；
   * 天气值不超过 threshold 时当作 0。
   */
  weather: z
    .strictObject({
      channel: z.enum(['steam', 'rain', 'wetness']),
      influence: z.number().min(-1).max(1),
      threshold: z.number().min(0).max(0.99).default(0),
    })
    .optional(),
  /** 喷的时候 Emitter 的 rate 变小，初速跟着降多少：1 完全成比例，0 只减数量。 */
  throttle: z.number().min(0).max(1).default(0),
  /**
   * 只有脚下是这些材质才喷，喷口挪到脚下那块面上、朝面的法线：砸在水里起水花，砸在木板上飞木屑。
   * 不写就从发射器原地喷，不管脚下。
   */
  ground: z.array(z.enum(FOOTINGS)).min(1).optional(),
  /** 出生以后跟着发射器走，不自己飞：爬在身上的霜、烧红的接缝。 */
  follow: z.boolean().default(false),
  /** 场景一出现就已经喷了一会儿，不从零开始。 */
  prewarm: z.boolean().default(true),
});

export const motionSchema = z.strictObject({
  /** 重力的倍数。 */
  gravity: z.number().default(0),
  /** 热浮力，米/秒²；随 cooling 秒衰减。 */
  buoyancy: z.number().default(0),
  cooling: z.number().positive().default(1),
  /** 速度趋向周围空气的快慢，1/秒。 */
  drag: z.number().min(0).default(0),
  /** 周围空气有多少跟着风走。 */
  wind: z.number().min(0).max(1).default(0),
  /** 旋度噪声：无散度的翻卷。strength 米/秒，scale 是涡的大小（米），growth 是多少秒后才充分展开。 */
  turbulence: z
    .strictObject({
      strength: z.number().min(0),
      scale: z.number().positive(),
      growth: z.number().min(0).default(0),
    })
    .default({ strength: 0, scale: 1, growth: 0 }),
  /** 自转，度/秒，正负随机。 */
  spin: range.default([0, 0]),
  /**
   * 碰到画面里的表面和水面怎么办：
   *   slide 贴着表面摊开（汽）  bounce 弹开（火花）  stick 粘住再往下流（墨）  splash 撞碎了溅开（水）
   */
  collision: z
    .discriminatedUnion('mode', [
      z.strictObject({ mode: z.literal('none') }),
      z.strictObject({ mode: z.literal('slide') }),
      z.strictObject({
        mode: z.literal('bounce'),
        restitution: z.number().min(0).max(1),
        friction: z.number().min(0).max(1),
      }),
      z.strictObject({
        mode: z.literal('stick'),
        /** 在竖直面上往下流的速度，米/秒。 */
        flow: z.number().min(0),
        /** 落在水面上摊成直径多少米的一片，慢慢化开；0 是沉下去。 */
        spread: z.number().min(0).default(0),
      }),
      z.strictObject({
        mode: z.literal('splash'),
        /** 溅起来的速度占撞上去的几成。 */
        scatter: z.number().min(0).max(1),
        /** 溅出来的小滴是原来的几分之几大。 */
        shrink: z.number().min(0).max(1).default(0.5),
      }),
    ])
    .default({ mode: 'none' }),
});

const path = z.string().startsWith('effects/');

export const layerSchema = z.strictObject({
  name: z.string(),
  emission: z.union([path, emissionSchema]),
  motion: z.union([path, motionSchema]),
  appearance: z.union([path, appearanceSchema]),
});

/** 照着另一个特效改：尺寸、数量、颜色几倍。大号的砸地、小一口的浊气都这么写，不用再抄一遍。 */
export const variantSchema = z.strictObject({
  effect: path,
  scale: z.number().positive().default(1),
  /** 时间几倍；不写就是尺寸的平方根，重力才对得上。 */
  time: z.number().positive().optional(),
  /** 粒子数量几倍。 */
  amount: z.number().positive().default(1),
  /** 乘到颜色上，发光的不变。 */
  tint: color.default([1, 1, 1]),
});

export const effectSchema = z.strictObject({
  variantOf: variantSchema.optional(),

  layers: z.array(layerSchema).default([]),
  lights: z.array(effectLightSchema).default([]),
});

export type Emission = z.output<typeof emissionSchema>;
export type Variant = z.output<typeof variantSchema>;
export type Motion = z.output<typeof motionSchema>;
