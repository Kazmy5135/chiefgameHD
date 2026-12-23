import type { Weather } from '#engine';
import type { SkyState } from '#game';

const STEP = 0.1;

/** 天：离下雨、离雨停还有几秒。天气是时间的函数，一轮的雨从哪到哪先找出来。 */
export class Sky implements SkyState {
  phase = 0;
  stage: SkyState['stage'] = 'clear';
  rainIn = 0;
  clearIn = 0;
  duration = 0;
  /** 雨停了几秒；正在下是 0。 */
  sinceRain = Infinity;
  private readonly weather: Weather;
  private readonly warning: number;
  private readonly onset: number;
  private readonly end: number;

  /** threshold 是雨多大才算下起来、开始烫人；warning 是雨前几秒开始提醒。 */
  constructor(weather: Weather, { threshold, warning }: { threshold: number; warning: number }) {
    this.weather = weather;
    this.warning = warning;
    const { period } = weather;
    const falling = (phase: number): boolean => weather.sample((phase + period) % period).rain >= threshold;
    const phases = Array.from({ length: Math.round(period / STEP) }, (_, i) => i * STEP);
    this.onset = phases.find((phase) => falling(phase) && !falling(phase - STEP)) ?? Infinity;
    this.end = phases.find((phase) => !falling(phase) && falling(phase - STEP)) ?? Infinity;
  }

  get isRaining(): boolean {
    return this.stage === 'rain';
  }

  update(time: number): void {
    const { period } = this.weather;
    const until = (moment: number): number => (moment - this.phase + period) % period;
    this.phase = this.weather.phase(time);
    if (!Number.isFinite(this.onset)) return;
    const wet = (this.end - this.onset + period) % period;
    const [rainIn, clearIn] = [until(this.onset), until(this.end)];
    if (clearIn <= rainIn && clearIn > 0) {
      Object.assign(this, { stage: 'rain', rainIn: 0, clearIn, duration: wet, sinceRain: 0 });
    } else {
      const stage = rainIn <= this.warning ? 'warning' : 'clear';
      const duration = period - wet;
      Object.assign(this, { stage, rainIn, clearIn: 0, duration, sinceRain: duration - rainIn });
    }
  }
}
