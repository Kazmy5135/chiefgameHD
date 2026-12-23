import type { Weather } from '#engine';
import type { RainProfile } from '../config/rainProfile.ts';
import { Omen } from './omen.ts';
import { RainResponse } from './rainResponse.ts';

const LEVELS = ['puddles', 'runoff', 'agitation', 'stains'] as const;

/** 雨留下的各种水，都是 0–1。 */
export type WetLevels = Readonly<Record<(typeof LEVELS)[number], number>>;

/** 换天气或换雨时重算一次的表。 */
interface Tables {
  readonly weather: Weather;
  readonly rain: RainProfile;
  readonly responses: Record<keyof WetLevels, RainResponse>;
  readonly omen: Omen;
}

/** 由天气推出积水、檐口流量等，换场景时自动重算。 */
export class WetState {
  private tables: Tables | undefined;

  at(rain: RainProfile, weather: Weather, time: number): WetLevels {
    const { responses } = this.tablesFor(rain, weather);
    const phase = weather.phase(time);
    return byLevel((level) => responses[level].at(phase));
  }

  /** 雨来之前水面不安分的程度，0–1。 */
  omenAt(rain: RainProfile, weather: Weather, time: number): number {
    return this.tablesFor(rain, weather).omen.at(weather.phase(time));
  }

  private tablesFor(rain: RainProfile, weather: Weather): Tables {
    if (this.tables?.weather === weather && this.tables.rain === rain) return this.tables;
    const { wet, omen } = rain;
    const rainAt = (phase: number): number => weather.sample(phase).rain;
    this.tables = {
      weather,
      rain,
      responses: byLevel((level) => new RainResponse(rainAt, weather.period, wet[level])),
      omen: new Omen(weather, omen),
    };
    return this.tables;
  }
}

function byLevel<T>(value: (level: keyof WetLevels) => T): Record<keyof WetLevels, T> {
  return Object.fromEntries(LEVELS.map((level) => [level, value(level)])) as Record<keyof WetLevels, T>;
}
