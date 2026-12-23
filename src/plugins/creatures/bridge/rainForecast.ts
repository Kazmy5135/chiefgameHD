import type { Weather } from '#engine';
import { RAIN_THRESHOLD, type Surroundings } from '../creature/surroundings.ts';

/** 找下雨时刻的步长，秒。 */
const STEP = 0.1;

/** 天气是时间的函数，提前把一轮里哪几秒开始下雨找出来，怪物才能提前躲。 */
export class RainForecast {
  private readonly weather: Weather;
  /** 一轮里开始下雨的时刻，秒。 */
  private readonly onsets: readonly number[];

  constructor(weather: Weather) {
    this.weather = weather;
    const falling = (phase: number): boolean => weather.sample(phase).rain >= RAIN_THRESHOLD;
    this.onsets = Array.from({ length: Math.ceil(weather.period / STEP) }, (_, i) => i * STEP).filter(
      (phase) => falling(phase) && !falling((phase - STEP + weather.period) % weather.period),
    );
  }

  read(time: number): Pick<Surroundings, 'rain' | 'rainIn'> {
    const { period } = this.weather;
    const phase = this.weather.phase(time);
    const { rain } = this.weather.sample(phase);
    if (rain >= RAIN_THRESHOLD) return { rain, rainIn: 0 };
    return { rain, rainIn: Math.min(...this.onsets.map((onset) => (onset - phase + period) % period)) };
  }
}
