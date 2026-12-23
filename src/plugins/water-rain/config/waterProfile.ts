import { color, triple } from '#engine';
import { z } from 'zod';

const fraction = z.number().min(0).max(1);
const span = z
  .tuple([z.number().min(0), z.number().positive()])
  .refine(([min, max]) => min < max, '写成 [小, 大]');

/** 停雨和暴雨两头的值，中间按水面的骚动程度插值。 */
const calmToStorm = z.strictObject({ calm: z.number().min(0), storm: z.number().min(0) });

/** 一片水的长相，放在 `content/water/`。 */
export const waterProfileSchema = z.strictObject({
  /** 水体本身：每米吸收和散射多少，决定浑浊程度和颜色。 */
  medium: z.strictObject({
    absorption: triple,
    scattering: triple,
    /** 天光照进泥水再散出来的只剩几成。直射光成束地往深处走，照得透；散开的天光多半在水面就反走了。 */
    skyGlow: fraction,
    refractiveIndex: z.number().min(1).max(2),
    /** 浅处搅起来的淡泥，水下的路靠它认：最浓时盖住水底几成，水底比 depth 米还深就没有了。 */
    silt: z.strictObject({ color, amount: fraction, depth: z.number().positive() }),
  }),
  /**
   * 太阳在水面上的闪光。云把太阳摊成一大片，散进云里的那些已经在天空的倒影里了：
   * spread 是摊多开（当成多出来的坡度方差），beam 是还成一束的剩几成，晴天是 1。
   */
  sun: z.strictObject({ spread: z.number().positive(), beam: fraction }),
  /** 炉门、灯火这样又亮又暖的东西，暴雨里倒影再亮几倍，静水上只用一成半；0 是照真的来。 */
  lampGain: z.number().min(0),
  /** 停雨时也在的缓慢起伏。 */
  swell: z.strictObject({
    /** 图案多大一块重复，米；雨点和冒泡图案是它的整数分之一。 */
    tile: z.number().positive(),
    wavelength: span,
    /** 坡度的均方根。0.02 像镜子，0.1 就碎了。 */
    slope: calmToStorm,
    /** 波走的方向，度，0 是 +X。 */
    heading: z.number(),
    /** 方向散开的程度，度。 */
    spread: z.number().min(0).max(180),
  }),
  /** 阵风吹皱的一条条：顺着波走的方向拉长，条纹里的坡度多出几倍，条纹长宽几米。 */
  gusts: z.strictObject({
    strength: z.number().min(0),
    size: z.tuple([z.number().positive(), z.number().positive()]),
  }),
  boil: z.strictObject({
    /** 没放 BoilSpot 的地方，随机冒泡的面积比例。 */
    ambient: fraction,
    /** 雨来之前涨到这么多。 */
    restless: fraction,
    /** 翻滚的水包有多高，米。 */
    domeHeight: z.number().min(0),
    bubbleRadius: span,
  }),
  /** 水面上的油膜：压平细波、带一点干涉色。 */
  film: z.strictObject({
    coverage: fraction,
    /** 膜厚范围，纳米。 */
    thickness: span,
    iridescence: fraction,
    /** 油膜底下还剩多少细波。 */
    damping: fraction,
  }),
  /** 浮沫：贴着桩子、绕着冒泡处聚。 */
  foam: z.strictObject({
    color,
    coverage: fraction,
    contactWidth: z.number().positive(),
    /** 暴雨时砸出来的碎沫盖住多少。 */
    rain: fraction,
    /** 暴雨时几成水面被砸成小坑，映的是四周平均的天光，不是对面的东西。 */
    pits: fraction,
    /** 暴雨溅起的水雾有多浓：正对着往下看时的不透明度，斜着看更浓。 */
    spray: fraction,
  }),
  /** 物体推出来的波。 */
  wake: z.strictObject({
    speed: z.number().positive(),
    /** 每秒衰减的速率。 */
    damping: z.number().min(0),
  }),
  caustics: z.strictObject({
    /** 光纹在水面以外多远处聚焦，米：近处的壁和远处的檐底各一档。 */
    focus: span,
    /** 光纹亮度相对物理值的倍数。 */
    gain: z.number().min(0),
    /** 太阳的反光最高照到水面以上几米；灯的不受它限制。 */
    sunReach: z.number().positive(),
  }),
});

export type WaterProfile = z.output<typeof waterProfileSchema>;
