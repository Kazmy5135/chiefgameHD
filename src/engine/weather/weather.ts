import { z } from 'zod';
import { color, triple } from '../content/values.ts';

/** 任意时刻的天气。全引擎只有这一份，所有模块都从这里读，不各自计时。 */
const weatherState = z.strictObject({
  /** 雨强：0 停雨，1 最大。 */
  rain: z.number().min(0).max(1),
  /** 露天表面的湿润程度，雨停后慢慢降。 */
  wetness: z.number().min(0).max(1),
  /** 水面比平时高多少，米。平时的水面在 y = 0。 */
  waterLevel: z.number().min(0),
  /** 蒸汽量，乘到各处冒汽的强度上。 */
  steam: z.number().min(0).max(1),
  /** 雾的消光系数，1/米。 */
  fogDensity: z.number().min(0),
  /** 雾向上变稀的高度，米。 */
  fogHeight: z.number().positive(),
  fogColor: color,
  /** 风速，米/秒。 */
  wind: triple,
  /** 从场景指向主光。 */
  sunDirection: triple,
  sunColor: color,
  /** 主光照度，勒克斯。 */
  sunIlluminance: z.number().min(0),
  /** 云底的暗处和地平线上的雾有多亮，尼特。 */
  skyZenith: color,
  skyHorizon: color,
  /** 云盖住多少天，0 晴，1 盖满。 */
  cloudCover: z.number().min(0).max(1),
  /** 云底离水面多高，米。暴雨时压低。 */
  cloudBase: z.number().positive(),
  /** 漏光的云缝开了多大，0 合上。 */
  cloudGap: z.number().min(0).max(1),
  /** 场景曝光，EV100；镜头可以再加偏移。 */
  exposure: z.number(),
});

export type WeatherState = z.output<typeof weatherState>;

/** 不随天气变的云层参数。 */
const cloudConfig = z.strictObject({
  /** 从场景指向云缝。 */
  gapDirection: triple,
  /** 云缝半径，米。 */
  gapRadius: z.number().positive(),
  /** 云层厚度、一团云的大小，米。 */
  thickness: z.number().positive(),
  puffSize: z.number().positive(),
  /** 最浓处的消光系数，1/米。 */
  extinction: z.number().positive(),
  /** 整层云飘的速度，[x, z]，米/秒；高处的风和地面的不一样。 */
  drift: z.tuple([z.number(), z.number()]),
  /** 云絮往上翻的速度，米/秒。 */
  churn: z.number(),
  /** 各种光相对天气颜色的倍数：云上的天光和地面反光乘 skyZenith，云缝的光乘主光，雾乘 skyHorizon。 */
  brightness: z.strictObject({
    skylight: z.number().min(0),
    gap: z.number().min(0),
    haze: z.number().min(0),
    bounce: z.number().min(0),
    /** 照亮场景的天光是看得见的几倍。效果图里天压得暗而地面不暗，照实算地面会全黑。 */
    lighting: z.number().min(0),
  }),
});

export type CloudConfig = z.output<typeof cloudConfig>;

export const weatherCycleSchema = z.strictObject({
  /** 一轮的长度，秒。 */
  period: z.number().positive(),
  clouds: cloudConfig,
  base: weatherState,
  /** 只写相对 base 有变化的字段；字段之间各自插值，首尾相接。 */
  keyframes: z.array(z.strictObject({ time: z.number().min(0), state: weatherState.partial() })),
});

export type WeatherCycle = z.output<typeof weatherCycleSchema>;

type Track = { readonly time: number; readonly value: number | readonly number[] }[];

/** 天气是时间的纯函数：给定时刻就能算出状态，所以截图可以直接跳到任意时刻。 */
export class Weather {
  /** 当前时刻的状态，由引擎每帧更新。 */
  state: WeatherState;
  /** 天气时间相对模拟时间的偏移，跳时刻时用。 */
  offset = 0;
  private readonly cycle: WeatherCycle;
  private readonly tracks = new Map<keyof WeatherState, Track>();

  constructor(cycle: WeatherCycle) {
    this.cycle = cycle;
    for (const key of Object.keys(cycle.base) as (keyof WeatherState)[]) {
      const track = cycle.keyframes
        .filter(({ state }) => state[key] !== undefined)
        .map(({ time, state }) => ({ time, value: state[key]! }))
        .sort((a, b) => a.time - b.time);
      if (track.length > 0) this.tracks.set(key, track);
    }
    this.state = this.sample(0);
  }

  get clouds(): CloudConfig {
    return this.cycle.clouds;
  }

  get period(): number {
    return this.cycle.period;
  }

  /** 当前处在一轮里的第几秒。 */
  phase(time: number): number {
    const { period } = this.cycle;
    return (((time + this.offset) % period) + period) % period;
  }

  update(time: number): void {
    this.state = this.sample(this.phase(time));
  }

  sample(phase: number): WeatherState {
    const animated = [...this.tracks].map(([key, track]) => [
      key,
      sampleTrack(track, phase, this.cycle.period),
    ]);
    return { ...this.cycle.base, ...Object.fromEntries(animated) } as WeatherState;
  }
}

/** 高度 y 的地方水有多深，米；在水面以上是 0。踩没踩水、蹚水慢多少都问它。 */
export function waterDepthAt({ state }: Weather, y: number): number {
  return Math.max(state.waterLevel - y, 0);
}

function sampleTrack(track: Track, phase: number, period: number): number | number[] {
  const nextIndex = Math.max(
    0,
    track.findIndex(({ time }) => time > phase),
  );
  const next = track[nextIndex];
  const previous = track.at(nextIndex - 1) ?? next;
  const span = (next.time - previous.time + period) % period || period;
  const t = ((phase - previous.time + period) % period) / span;
  return mix(previous.value, next.value, t);
}

function mix(a: number | readonly number[], b: number | readonly number[], t: number): number | number[] {
  if (typeof a === 'number' || typeof b === 'number') return Number(a) + (Number(b) - Number(a)) * t;
  return a.map((value, i) => value + (b[i] - value) * t);
}
