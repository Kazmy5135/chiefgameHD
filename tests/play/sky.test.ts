import { describe, expect, it } from 'vitest';
import { FIXED_STEP } from '../../src/engine/core/clock.ts';
import { Weather, weatherCycleSchema } from '../../src/engine/weather/weather.ts';
import { Sky } from '../../src/play/scene/sky.ts';
import { readContent } from '../../tools/lib/content.ts';

const cycle = readContent().load('weather/scald_cycle', weatherCycleSchema);

/** 从一轮的第 phase 秒开始走；每次下起雨记一个时刻。 */
class Days {
  readonly weather = new Weather(cycle);
  readonly sky = new Sky(this.weather, { threshold: 0.29, warning: 8 });
  readonly onsets: number[] = [];
  readonly stages: string[] = [];
  /** 天气一步最多走了几秒。 */
  fastest = 0;
  time = 0;

  constructor(phase: number) {
    this.weather.offset = phase;
    this.sky.update(0);
  }

  run(seconds: number): void {
    for (const end = this.time + seconds; this.time < end;) {
      const [stage, phase] = [this.sky.stage, this.sky.phase];
      this.time += FIXED_STEP;
      this.sky.update(this.time);
      this.fastest = Math.max(this.fastest, (this.sky.phase - phase + cycle.period) % cycle.period);
      if (this.sky.stage === stage) continue;
      this.stages.push(this.sky.stage);
      if (this.sky.isRaining) this.onsets.push(this.time);
    }
  }
}

describe('把下一场雨提前', () => {
  it('到点就下，照常预警，天色不跳；之后的雨按原来的间隔', () => {
    const days = new Days(5);
    days.sky.hasten(30, 5);
    days.run(130);
    expect(days.onsets[0]).toBeCloseTo(30, 0);
    expect(days.stages.slice(0, 3)).toEqual(['warning', 'rain', 'clear']);
    expect(days.onsets[1] - days.onsets[0]).toBeCloseTo(cycle.period, 0);
    expect(days.fastest).toBeLessThan(FIXED_STEP * 5 + 1e-6);
  });

  it('本来就快下了，或者正在下，就不动', () => {
    for (const phase of [40, 70]) {
      const days = new Days(phase);
      const { offset } = days.weather;
      days.sky.hasten(30, 5);
      days.run(5);
      expect(days.weather.offset).toBe(offset);
    }
  });
});
