import { triple } from '#engine';
import { z } from 'zod';

/**
 * 空气的质感。浓度、高度、颜色、风随时刻变，由天气给；这里是不随时刻变的部分。
 * 字段名与 shaders/fog/atmosphere.wgsl 的 `struct Atmosphere` 一致，直接当 uniform 用。
 */
export const atmosphereSchema = z.strictObject({
  /** 乘在天气的雾色上：天气管随时刻怎么变，这里定雾有多亮、偏冷还是偏暖。 */
  tint: triple,
  /**
   * 离镜头多远开始有大雾、多远完全起来，米。真实的雾没有这种事，但近处的水面和倒影要清楚，
   * 远处又要一层层化掉，只能这样。贴水面的汽按一半的距离算。
   */
  clearDistance: z.tuple([z.number().min(0), z.number().positive()]),
  /** 大雾里浓淡斑块的大小，米。 */
  patchScale: z.number().positive(),
  /** 斑块的反差：0 均匀，1 有的地方几乎没有雾。 */
  patchAmount: z.number().min(0).max(1),
  /** 贴着水面那层汽：蒸汽量为 1 时的消光系数（1/米）、厚度（米）、花纹大小（米）、上升速度（米/秒）。 */
  mistDensity: z.number().min(0),
  mistHeight: z.number().positive(),
  mistScale: z.number().positive(),
  mistRise: z.number(),
  /** 那层汽聚成一团一团：团有多大（米）、水面盖住几成。团和团之间水面是干净的。 */
  mistClumpScale: z.number().positive(),
  mistCover: z.number().min(0).max(1),
  /** 粒子喷出的汽有多少算进雾里：决定汽柱挡光柱、被灯照出光晕的程度。 */
  steamCoupling: z.number().min(0).max(1),
  /** 雾滴的前向散射，越大逆光越亮。 */
  anisotropy: z.number().min(0).max(0.95),
  /** 主光、灯、天光在雾里的亮度倍数；1 是物理上的值。 */
  sunScattering: z.number().min(0),
  /** 光柱从窟窿往下每走一米，边上化开多宽，米。靠窟窿处清楚，越往下越散。 */
  shaftSpread: z.number().min(0),
  lampScattering: z.number().min(0),
  skyScattering: z.number().min(0),
  /** 雾在天空上盖几成。天空自己带着远处的雾，盖满会把云糊掉。 */
  skyFog: z.number().min(0).max(1),
});

export type Atmosphere = z.output<typeof atmosphereSchema>;
