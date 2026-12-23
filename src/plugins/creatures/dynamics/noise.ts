import type { Random } from '#engine';
import { lerp, smoothstep } from '../math/scalar.ts';

/** 一维平滑噪声，-1 到 1。每个实例一条独立的曲线。 */
export class SmoothNoise {
  private readonly random: Random;
  private from: number;
  private to: number;
  private phase: number;

  constructor(random: Random) {
    this.random = random;
    this.from = random.range(-1, 1);
    this.to = random.range(-1, 1);
    this.phase = random.next();
  }

  /** 前进 dt 秒；frequency 是每秒换几次方向。 */
  advance(dt: number, frequency: number): number {
    this.phase += dt * frequency;
    while (this.phase >= 1) {
      this.phase -= 1;
      this.from = this.to;
      this.to = this.random.range(-1, 1);
    }
    return lerp(this.from, this.to, smoothstep(this.phase));
  }
}
