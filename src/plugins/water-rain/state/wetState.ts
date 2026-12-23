import type { Weather } from '#engine';
import type { RainProfile } from '../config/rainProfile.ts';
import { Omen } from './omen.ts';
import { RainResponse } from './rainResponse.ts';

const LEVELS = ['puddles', 'runoff', 'agitation', 'stains'] as const;

/** 雨留下的各种水，都是 0–1。 */
export type WetLevels = Readonly<Record<(typeof LEVELS)[number], number>>;

/** 换天气时重算一次的表。 */
interface Tables {
  readonly weather: Weather;
  readonly responses: Record<keyof WetLevels, RainResponse>;
  readonly omen: Omen;
}

/** 由天气推出积水、檐口流量等，换场景（换 Weather）时自动重算。 */
export class WetState {
  private readonly profile: RainProfile;
  private tables: Tables | undefined;

  constructor(profile: RainProfile) {
    this.profile = profile;
  }

  at(weather: Weather, time: number): WetLevels {
    const { responses } = this.tablesFor(weather);
    const phase = weather.phase(time);
    return byLevel((level) => responses[level].at(phase));
  }

  /** 雨来之前水面不安分的程度，0–1。 */
  omenAt(weather: Weather, time: number): number {
    return this.tablesFor(weather).omen.at(weather.phase(time));
  }

  private tablesFor(weather: Weather): Tables {
    if (this.tables?.weather === weather) return this.tables;
    const { wet, omen } = this.profile;
    const rainAt = (phase: number): number => weather.sample(phase).rain;
    this.tables = {
      weather,
      responses: byLevel((level) => new RainResponse(rainAt, weather.period, wet[level])),
      omen: new Omen(weather, omen),
    };
    return this.tables;
  }
}

function byLevel<T>(value: (level: keyof WetLevels) => T): Record<keyof WetLevels, T> {
  return Object.fromEntries(LEVELS.map((level) => [level, value(level)])) as Record<keyof WetLevels, T>;
}
