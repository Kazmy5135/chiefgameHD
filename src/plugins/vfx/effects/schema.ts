import { color, triple } from '#engine';
import { z } from 'zod';
import { curve } from './curves.ts';

/**
 * 一种特效 = 若干层，每层 = 发射 + 运动 + 外观。三部分各自独立，可以写在层里，
 * 也可以写成 content/effects/ 下的路径，让多种特效共用（`"motion": "effects/motions/steam_jet"`）。
 */

/** `[最小, 最大]`，每个粒子随机取；写成一个数表示固定。 */
const range = z.union([
  z.number().transform((value): [number, number] => [value, value]),
  z.tuple([z.number(), z.number()]).refine(([min, max]) => min <= max, '范围要从小到大'),
]);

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
  /** 发射量跟着天气走：influence 为 1 完全由它决定，0 不受影响；天气值不超过 threshold 时当作 0。 */
  weather: z
    .strictObject({
      channel: z.enum(['steam', 'rain', 'wetness']),
      influence: z.number().min(0).max(1),
      threshold: z.number().min(0).max(0.99).default(0),
    })
    .optional(),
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
   *   slide 贴着表面摊开（汽）  bounce 弹开（火花）  stick 粘住再往下流（墨）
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
      }),
    ])
    .default({ mode: 'none' }),
});

const shared = {
  /** 直径，米。 */
  size: range,
  sizeOverLife: curve.default([[0, 1]]),
  opacityOverLife: curve.default([[0, 1]]),
};

export const appearanceSchema = z.discriminatedUnion('kind', [
  /** 汽和烟：模拟出来的翻卷形状，六个方向受光。 */
  z.strictObject({
    kind: z.literal('smoke'),
    ...shared,
    flipbook: z.string(),
    color: color.default([1, 1, 1]),
    /** 正中间的光学厚度；1 半透，4 以上看不穿。 */
    density: z.number().positive(),
    /** 变淡时有多少是从边上碎开，而不是整片变透明。 */
    erosion: z.number().min(0).max(1).default(0.6),
    /** 逆光透亮的集中程度，0 各向同性。 */
    anisotropy: z.number().min(0).max(0.95).default(0.6),
  }),
  /** 发光的铁屑：按温度发光，拉成线。 */
  z.strictObject({
    kind: z.literal('spark'),
    ...shared,
    /** 刚飞出来的温度，开尔文。 */
    temperature: z.number().positive(),
    temperatureOverLife: curve.default([
      [0, 1],
      [1, 0.45],
    ]),
    /** 刚飞出来的亮度，尼特。 */
    luminance: z.number().positive(),
    /** 拖影等于多少秒里走过的路。 */
    streak: z.number().min(0),
  }),
  /** 稠的液体：有厚度、有高光的滴和流痕。 */
  z.strictObject({
    kind: z.literal('liquid'),
    ...shared,
    color,
    roughness: z.number().min(0.02).max(1),
    streak: z.number().min(0).default(0.02),
  }),
  /** 灯火、炉火。 */
  z.strictObject({
    kind: z.literal('flame'),
    ...shared,
    temperature: z.number().positive(),
    luminance: z.number().positive(),
    /** 高和宽的比。 */
    aspect: z.number().positive().default(2.2),
    flicker: z.number().min(0).max(1).default(0.2),
  }),
  /** 不透明的碎块：煤、锈渣。有温度就从裂缝里透出红光。 */
  z.strictObject({
    kind: z.literal('chunk'),
    ...shared,
    color,
    roughness: z.number().min(0.02).max(1),
    /** 刚飞出来的温度，开尔文；不写就是冷的。 */
    temperature: z.number().positive().default(300),
    temperatureOverLife: curve.default([[0, 1]]),
    /** 最热时裂缝的亮度，尼特。 */
    luminance: z.number().min(0).default(0),
  }),
  /** 浮在水面、边缘伸出细须慢慢化开的一片：墨、血。发射器放在水面高度。 */
  z.strictObject({
    kind: z.literal('slick'),
    ...shared,
    color,
    /** 边缘的细须伸多长，相对半径。 */
    tendrils: z.number().min(0).max(1).default(0.5),
  }),
  /** 浮尘：只在被主光或灯直接照到时发亮的小点，用来衬托光柱。 */
  z.strictObject({
    kind: z.literal('mote'),
    ...shared,
    color: color.default([1, 1, 1]),
    /** 反光比白纸强多少倍；迎着光看亮晶晶的，所以大于 1。 */
    glint: z.number().positive(),
    anisotropy: z.number().min(0).max(0.95).default(0.6),
  }),
  /** 热气：只扭曲身后的画面，自己没有颜色。 */
  z.strictObject({
    kind: z.literal('haze'),
    ...shared,
    /** 最大偏移占画面高度的比例，按 1 米远算。 */
    strength: z.number().min(0),
  }),
]);

const path = z.string().startsWith('effects/');

export const layerSchema = z.strictObject({
  name: z.string(),
  emission: z.union([path, emissionSchema]),
  motion: z.union([path, motionSchema]),
  appearance: z.union([path, appearanceSchema]),
});

export const effectSchema = z.strictObject({
  layers: z.array(layerSchema).min(1),
});

export type Emission = z.output<typeof emissionSchema>;
export type Motion = z.output<typeof motionSchema>;
export type Appearance = z.output<typeof appearanceSchema>;
export type AppearanceKind = Appearance['kind'];
