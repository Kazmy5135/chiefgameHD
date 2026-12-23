import type { Weather } from '#engine';
import type { RainProfile } from '../config/rainProfile.ts';
import { RainResponse } from './rainResponse.ts';

const LEVELS = ['puddles', 'runoff', 'agitation', 'stains'] as const;

/** 雨留下的各种水，都是 0–1。 */
export type WetLevels = Readonly<Record<(typeof LEVELS)[number], number>>;

/** 由天气推出积水、檐口流量等，换场景（换 Weather）时自动重算。 */
export class WetState {
  private readonly profile: RainProfile;
  private weather: Weather | undefined;
  private responses: Record<keyof WetLevels, RainResponse> | undefined;

  constructor(profile: RainProfile) {
    this.profile = profile;
  }

  at(weather: Weather, time: number): WetLevels {
    if (this.weather !== weather || !this.responses) {
      this.weather = weather;
      this.responses = byLevel(
        (level) =>
          new RainResponse((phase) => weather.sample(phase).rain, weather.period, this.profile.wet[level]),
      );
    }
    const responses = this.responses;
    const phase = weather.phase(time);
    return byLevel((level) => responses[level].at(phase));
  }
}

function byLevel<T>(value: (level: keyof WetLevels) => T): Record<keyof WetLevels, T> {
  return Object.fromEntries(LEVELS.map((level) => [level, value(level)])) as Record<keyof WetLevels, T>;
}
