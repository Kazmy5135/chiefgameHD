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
  private time = 0;
  /** 正赶着让雨在哪一刻到，天走得快几倍。 */
  private rush: { readonly at: number; readonly pace: number } | undefined;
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

  /** 离下雨还有 seconds 秒以上，就提前到那时候下。天快走 pace 倍赶上，不一下跳过去，天色、水位、压力表才连得上。 */
  hasten(seconds: number, pace: number): void {
    if (!this.isRaining && this.rainIn > seconds) this.rush = { at: this.time + seconds, pace };
  }

  update(time: number): void {
    const { period } = this.weather;
    const until = (moment: number): number => (moment - this.phase + period) % period;
    this.phase = this.weather.phase(time);
    if (!Number.isFinite(this.onset)) return;
    this.catchUp(time, until(this.onset));
    this.time = time;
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

  private catchUp(time: number, rainIn: number): void {
    if (!this.rush) return;
    const late = time + rainIn - this.rush.at;
    const skip = Math.min(late, (this.rush.pace - 1) * (time - this.time));
    if (skip === late) this.rush = undefined;
    this.weather.offset += skip;
    this.phase = this.weather.phase(time);
  }
}
