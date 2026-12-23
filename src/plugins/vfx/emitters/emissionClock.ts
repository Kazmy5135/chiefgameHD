import type { WeatherState } from '#engine';
import type { Emission } from '../effects/schema.ts';

export interface Spawn {
  /** 这一步第一个粒子的序号，从 0 数起，不回绕。 */
  readonly first: number;
  readonly count: number;
  /** 这一阵喷得有多猛，乘到初速上。 */
  readonly vigor: number;
}

/** 决定一个发射器每一步放出几个粒子。只依赖时间和种子，重放结果一样。 */
export class EmissionClock {
  private readonly emission: Emission;
  private readonly seed: number;
  private readonly scale: number;
  private elapsed = 0;
  private emitted = 0;
  private remainder = 0;

  /** scale：画质档对数量的缩放。 */
  constructor(emission: Emission, seed: number, scale: number) {
    this.emission = emission;
    this.seed = seed;
    this.scale = scale;
  }

  restart(): void {
    this.elapsed = 0;
    this.remainder = 0;
  }

  /** 从头播到现在多少秒。 */
  get time(): number {
    return this.elapsed;
  }

  step(dt: number, rate: number, weather: WeatherState): Spawn {
    const { emission } = this;
    const start = this.elapsed;
    this.elapsed += dt;
    const { amount, period } = emission.gust;
    const vigor = 1 + amount * (2 * smoothNoise(start / period, this.seed) - 1);
    const isFlowing = start < (emission.duration ?? Infinity);
    const strength = rate * this.scale * weatherFactor(emission, weather);

    if (isFlowing) this.remainder += emission.rate * dt * strength * vigor;
    let count = Math.floor(this.remainder);
    this.remainder -= count;
    for (const burst of emission.bursts) {
      if (burst.time >= start && burst.time < this.elapsed) count += burstSize(burst.count, strength);
    }
    if (start === 0) count += emission.sustain;

    const first = this.emitted;
    this.emitted += count;
    return { first, count, vigor: vigor * (1 - emission.throttle * (1 - Math.min(rate, 1))) };
  }
}

/** 同时活着的粒子最多有多少，用来分配槽位。 */
export function peakPopulation(emission: Emission, scale: number): number {
  const { rate, gust, life, bursts, sustain, duration = Infinity } = emission;
  const flowing = rate * (1 + gust.amount) * Math.min(life[1], duration);
  const burst = bursts.reduce((sum, { count }) => sum + burstSize(count, scale), 0);
  return Math.ceil(flowing * scale) + burst + sustain;
}

/** 只要在喷就至少有一个：整片的霜、灰壳只有一个粒子，画质降了也不能没有。 */
function burstSize(count: number, strength: number): number {
  return strength > 0 ? Math.max(1, Math.round(count * strength)) : 0;
}

function weatherFactor({ weather }: Emission, state: WeatherState): number {
  if (!weather) return 1;
  const { channel, influence, threshold } = weather;
  const level = Math.max(0, (state[channel] - threshold) / (1 - threshold));
  return 1 + influence * (influence > 0 ? level - 1 : level);
}

/** 一维平滑噪声，0–1。 */
function smoothNoise(position: number, seed: number): number {
  const cell = Math.floor(position);
  const t = position - cell;
  const blend = t * t * (3 - 2 * t);
  return hash(cell, seed) * (1 - blend) + hash(cell + 1, seed) * blend;
}

function hash(cell: number, seed: number): number {
  let h = Math.imul(cell ^ seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
