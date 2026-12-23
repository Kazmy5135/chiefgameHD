import { color } from '#engine';
import { z } from 'zod';

const seconds = z.number().positive();

/** 某样东西跟着雨涨落的快慢，秒：下雨时涨满约要 rise 的三倍，停雨后退净约要 fall 的三倍。 */
const response = z.strictObject({ rise: seconds, fall: seconds });

/** 一场雨的长相，放在 `content/rain/`。 */
export const rainProfileSchema = z.strictObject({
  /** 雨点落下的速度，米/秒；风速叠上去就是雨的斜度。 */
  fallSpeed: z.number().positive(),
  streaks: z.strictObject({
    color,
    /** 一根雨丝的粗细，米。 */
    width: z.number().positive(),
    /** 快门时间，秒，决定雨丝拖多长。 */
    shutter: seconds,
    opacity: z.number().min(0).max(1),
    brightness: z.number().positive(),
    /** 近处逐根画的范围，米。 */
    radius: z.number().positive(),
    /** 远处几层雨幕各在多远，米。 */
    sheets: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]),
  }),
  /** 暴雨到来时的雨墙。 */
  wall: z.strictObject({
    /** 雨强涨过这个值就算墙来了；墙前面还是这么大。 */
    threshold: z.number().min(0).max(0.99),
    /** 往哪边扫，度，0 是 +X，90 是 +Z。 */
    heading: z.number(),
    /** 沿 heading 从哪里走到哪里，米。 */
    start: z.number(),
    end: z.number(),
    thickness: z.number().positive(),
  }),
  /** 雨来之前多少秒水面开始不安分，泥泡变密。 */
  omen: seconds,
  /** 水面和积水上的雨圈。 */
  rings: z.strictObject({
    /** 每平方米每秒落几滴。 */
    density: z.number().positive(),
    speed: z.number().positive(),
    lifetime: seconds,
    amplitude: z.number().min(0),
    wavelength: z.number().positive(),
  }),
  splashes: z.strictObject({
    radius: z.number().positive(),
    /** 打在铜铁、木头、水面上的水花，中等大小的半宽，米。 */
    metal: z.number().positive(),
    wood: z.number().positive(),
    water: z.number().positive(),
    /** 同 drips.brightness。 */
    brightness: z.number().positive(),
  }),
  drips: z.strictObject({
    /** 遮挡物边沿的高差超过多少米才算屋檐。 */
    minimumDrop: z.number().positive(),
    width: z.number().positive(),
    /** 同一处每秒最多滴几滴。 */
    rate: z.number().positive(),
    /** 水珠比周围亮几倍：它把背后的灯和天光聚到一起。 */
    brightness: z.number().positive(),
    /** 屋面的水汇到檐口少数几个落水点：大约隔多远一处，一处有多宽，米。 */
    falls: z.strictObject({ spacing: z.number().positive(), width: z.number().positive() }),
    /** 一股水左右最多散开多少，米。 */
    streamWidth: z.number().positive(),
  }),
  /** 手摆的渗水点（Seep）和檐口不一样的地方，单位同 drips。 */
  seeps: z.strictObject({
    width: z.number().positive(),
    rate: z.number().positive(),
    brightness: z.number().positive(),
    streamWidth: z.number().positive(),
  }),
  wet: z.strictObject({
    /** 低处的积水。 */
    puddles: response,
    /** 低洼处一直干不掉的积水，0–1。 */
    standing: z.number().min(0).max(1),
    /** 屋面往檐口流的水，决定滴水的多少。 */
    runoff: response,
    /** 水面的骚动。 */
    agitation: response,
    /** 干掉以后留下的水渍。 */
    stains: response,
    /** 水面以上多高总是湿的，米。 */
    waterline: z.number().min(0),
  }),
});

export type RainProfile = z.output<typeof rainProfileSchema>;
export type ResponseTimes = z.output<typeof response>;
