import { z } from 'zod';

/** 某个速度下怎么迈步。 */
const pace = z.strictObject({
  /** 米/秒。 */
  speed: z.number().min(0),
  /** 左右各迈一步的秒数。 */
  period: z.number().positive(),
  /** 一只脚着地的时间占几成；小于 0.5 就是跑，有双脚离地的一刻。 */
  duty: z.number().min(0.2).max(0.8),
  /** 脚掌抬多高，米。 */
  lift: z.number().positive(),
  /** 脚跟着地时脚尖翘多少度。 */
  strike: z.number().min(0),
  /** 蹬地到最后脚跟抬多少度。 */
  push: z.number().min(0),
  /** 离地以后小腿往后甩，脚底朝后翻多少度。 */
  kick: z.number().min(0),
});

/** 两条腿怎么走。落点由实际速度推出来，所以玩法怎么改速度脚都不滑。 */
export const strideSchema = z.strictObject({
  /** 从慢到快，中间按比例。 */
  paces: z.array(pace).min(2),
  /** 低于它算站住了，米/秒。 */
  idleSpeed: z.number().positive(),
  /** 站着时脚离该站的地方多远、偏多少度就挪一步。 */
  settle: z.strictObject({
    distance: z.number().positive(),
    angle: z.number().positive(),
    /** 挪一步多少秒，抬多高。 */
    time: z.number().positive(),
    lift: z.number().positive(),
  }),
  /** 平常站着脚尖往外撇多少度。 */
  toeOut: z.number(),
  /** 走起来两脚往中线收几成。 */
  narrow: z.number().min(0).max(1),
  /** 踩着的脚最多被身子落下多远，米；再远就提前离地。 */
  stretch: z.number().positive(),
  /** 台阶上脚离台沿至少抬高多少，米。 */
  clearance: z.number().min(0),
});

export type StrideConfig = z.output<typeof strideSchema>;
export type Pace = z.output<typeof pace>;
