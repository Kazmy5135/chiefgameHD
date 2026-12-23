import { z } from 'zod';

const pair = z.tuple([z.number().positive(), z.number().positive()]);

/** 步态。成对的值是「慢走 → 全速」，按当前速度插值。 */
export const gaitSchema = z.strictObject({
  /** 全速是多少米每秒。 */
  topSpeed: z.number().positive(),
  /** 每条腿一个周期的秒数。 */
  period: pair,
  /** 一个周期最多往前跨多远，米；腿够不了更远，再快就只能加快步子。 */
  stride: z.number().positive().optional(),
  /** 一个周期里脚着地的比例；越重越大。 */
  duty: pair,
  /** 抬脚高度，米。 */
  lift: pair,
  /** 站着不动时，脚偏离该站的位置多远就挪一步，米。 */
  settle: z.number().positive(),
  /** 走动时脚最多被拖后多远，米，超过就提前迈。 */
  stretch: z.number().positive(),
  /** 抬脚前多少秒开始把重心挪开；几十吨的东西不挪开重心抬不起腿。 */
  anticipate: z.number().min(0).default(0),
  /** 每一步的时间和落点随机多少：时间是比例，落点是米。没有这个，步子就像机器。 */
  jitter: z.strictObject({ time: z.number().min(0).max(0.5), place: z.number().min(0) }),
});

export type GaitConfig = z.output<typeof gaitSchema> & {
  /** 高低差过了这么多就不走过去的怪，脚也不踩到那么低的地方，米；不写就只看腿够不够长。 */
  readonly ledge?: number | undefined;
};

/** 身体被脚步带出来的晃动。角度用度，距离用米。 */
export const swaySchema = z.strictObject({
  /** 上下起伏和侧倾回弹的快慢，赫兹。600 公斤约 2，几两重的约 7。 */
  frequency: z.number().positive(),
  damping: z.number().positive(),
  /** 每次落脚身体往下沉的速度，米/秒。 */
  footfall: z.number().min(0),
  /** 重心往还踩着地的脚那边挪几成。 */
  shift: z.number().min(0).max(1),
  /** 抬脚那侧往下塌的角度。 */
  tilt: z.number().min(0),
  /** 抬脚前（见步态的 anticipate）身体先往对面歪的角度，和 tilt 同一种量法。 */
  brace: z.number().min(0).default(0),
  /** 每 1 米/秒² 的加速度让身体往后仰多少度。 */
  lean: z.number().min(0),
});

export type SwayConfig = z.output<typeof swaySchema>;
