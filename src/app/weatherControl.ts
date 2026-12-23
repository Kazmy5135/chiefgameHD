import type { Engine } from '#engine';

/** 天气能走、能停、能拖。停的只是天气，水、汽、怪物照样动。 */
export class WeatherControl {
  private readonly engine: Engine;
  private heldPhase: number | undefined;

  constructor(engine: Engine) {
    this.engine = engine;
  }

  /** 一轮里的第几秒。 */
  get phase(): number {
    return this.heldPhase ?? this.engine.weather.phase(this.engine.clock.time);
  }

  get isPaused(): boolean {
    return this.heldPhase !== undefined;
  }

  seek(phase: number): void {
    const { weather, clock } = this.engine;
    if (this.isPaused) this.heldPhase = phase;
    weather.offset += phase - weather.phase(clock.time);
  }

  toggle(): void {
    this.heldPhase = this.isPaused ? undefined : this.phase;
  }

  /** 每帧推进之前调用。 */
  update(): void {
    if (this.heldPhase !== undefined) this.seek(this.heldPhase);
  }
}
