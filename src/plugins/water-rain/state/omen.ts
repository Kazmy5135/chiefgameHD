import type { Weather } from '#engine';

const STEP = 0.1;
/** 泥泡变密要用几秒。 */
const RAMP = 3;

/** 下雨之前水面先不安分：雨来之前 lead 秒开始，0 涨到 1；雨下大了自然看不见。 */
export class Omen {
  private readonly weather: Weather;
  private readonly start: number;
  private readonly duration: number;

  constructor(weather: Weather, lead: number) {
    this.weather = weather;
    const { period } = weather;
    const count = Math.round(period / STEP);
    const rain = Array.from({ length: count }, (_, i) => weather.sample(i * STEP).rain);
    const onset = rain.findIndex((amount, i) => amount > 0 && rain.at(i - 1) === 0);
    const peak = rain.findIndex((amount, i) => i >= onset && amount === Math.max(...rain));
    this.start = onset * STEP - lead;
    this.duration = onset < 0 ? 0 : lead + (peak - onset) * STEP;
  }

  /** phase 是一轮里的第几秒。 */
  at(phase: number): number {
    const { period } = this.weather;
    const elapsed = (((phase - this.start) % period) + period) % period;
    if (elapsed >= this.duration) return 0;
    return Math.min(1, elapsed / RAMP) * (1 - this.weather.sample(phase).rain);
  }
}
