import { color } from '#engine';
import { z } from 'zod';
import { curve } from './curves.ts';
import { range } from './range.ts';

const shared = {
  /** 直径，米。 */
  size: range,
  sizeOverLife: curve.default([[0, 1]]),
  opacityOverLife: curve.default([[0, 1]]),
};

/** 热的东西都按温度发光：颜色和明暗由温度定，luminance 只定最热时有多亮。 */
const heat = {
  /** 刚出来的温度，开尔文；不写就是冷的。 */
  temperature: z.number().positive().default(300),
  temperatureOverLife: curve.default([[0, 1]]),
  /** 最热时的亮度，尼特。 */
  luminance: z.number().min(0).default(0),
};

/** 拖影等于多少秒里走过的路。 */
const streak = z.number().min(0);

export const appearanceSchema = z.discriminatedUnion('kind', [
  /** 汽、烟、灰：模拟出来的翻卷形状，六个方向受光。写了温度就是一团火，冷下来露出烟自己的颜色。 */
  z.strictObject({
    kind: z.literal('smoke'),
    ...shared,
    ...heat,
    flipbook: z.string(),
    color: color.default([1, 1, 1]),
    /** 正中间的光学厚度；1 半透，4 以上看不穿。 */
    density: z.number().positive(),
    /** 变淡时有多少是从边上碎开，而不是整片变透明。 */
    erosion: z.number().min(0).max(1).default(0.6),
    /** 逆光透亮的集中程度，0 各向同性。 */
    anisotropy: z.number().min(0).max(0.95).default(0.6),
    /** 冲得快时顺着去的方向拉长。 */
    streak: streak.default(0),
  }),
  /** 发光的铁屑：按温度发光，拉成线。 */
  z.strictObject({
    kind: z.literal('spark'),
    ...shared,
    temperature: z.number().positive(),
    temperatureOverLife: curve.default([
      [0, 1],
      [1, 0.45],
    ]),
    luminance: z.number().positive(),
    streak,
  }),
  /** 液体：有厚度、有高光的滴、股和流痕。墨、血、油、水。 */
  z.strictObject({
    kind: z.literal('liquid'),
    ...shared,
    color,
    roughness: z.number().min(0.02).max(1),
    streak: streak.default(0.02),
    /** 透过它看得见多少身后的东西：墨 0，水 0.8 上下。高光不受影响。 */
    clarity: z.number().min(0).max(1).default(0),
    /** 飞着飞着被扯碎的程度：0 一直是圆滴，1 从一片扯成丝。 */
    tear: z.number().min(0).max(1).default(0),
  }),
  /** 灯火：灯芯上一朵不动的焰。喷出来的火用 smoke 加温度。 */
  z.strictObject({
    kind: z.literal('flame'),
    ...shared,
    temperature: z.number().positive(),
    luminance: z.number().positive(),
    /** 高和宽的比。 */
    aspect: z.number().positive().default(2.2),
    flicker: z.number().min(0).max(1).default(0.2),
  }),
  /** 不透明的碎块：煤、锈渣、木屑。有温度就从裂缝里透出红光。 */
  z.strictObject({
    kind: z.literal('chunk'),
    ...shared,
    ...heat,
    color,
    roughness: z.number().min(0.02).max(1),
    /** 长和宽的比；木屑 5 上下。 */
    aspect: z.number().min(1).default(1),
  }),
  /** 浮在水面、边缘伸出细须慢慢化开的一片：墨、血。发射器放在水面高度。 */
  z.strictObject({
    kind: z.literal('slick'),
    ...shared,
    color,
    /** 边缘的细须伸多长，相对半径。 */
    tendrils: z.number().min(0).max(1).default(0.5),
  }),
  /**
   * 盖在现成表面上的一层，自己没有形状：范围里看得见的表面都盖上。opacityOverLife 是长满了几成。
   *   crust 摊在地上的一层灰渣  frost 从中间爬开的霜  seam 沿一圈接缝透出的光
   *   scrape 顺着粒子去的方向刮出来的一道道印子  peel 泡软了起皱、裂开、翻边的角质
   */
  z.strictObject({
    kind: z.literal('coating'),
    ...shared,
    ...heat,
    pattern: z.enum(['crust', 'frost', 'seam', 'scrape', 'peel']),
    color: color.default([1, 1, 1]),
    roughness: z.number().min(0.02).max(1).default(0.8),
    /** 沿发射器 +Y 的厚度和直径之比；seam 就是缝有多宽。 */
    aspect: z.number().positive().default(1),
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

export type Appearance = z.output<typeof appearanceSchema>;
export type AppearanceKind = Appearance['kind'];
