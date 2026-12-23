/**
 * 惯性化混合：换动作时不把两套姿态叠着播，而是立刻切到新动作，
 * 把「旧输出和新目标的差」连同当时的速度记下来，用五次多项式衰减到 0。
 * 切换瞬间位置和速度都连续，且旧动作不用继续算。
 */
export class Inertializer {
  private readonly output: Float64Array;
  private readonly velocity: Float64Array;
  private readonly offset: Float64Array;
  private readonly offsetVelocity: Float64Array;
  private elapsed = Infinity;
  private duration = 0;
  private pending = 0;
  private primed = false;

  constructor(size: number) {
    this.output = new Float64Array(size);
    this.velocity = new Float64Array(size);
    this.offset = new Float64Array(size);
    this.offsetVelocity = new Float64Array(size);
  }

  /** 下一次 update 的目标来自新动作，用 duration 秒消化差值。 */
  trigger(duration: number): void {
    this.pending = Math.max(this.pending, duration);
  }

  /** 各通道换了主人（两头互换）：第 i 个接着用 from[i] 的值和速度，再慢慢过渡到新动作。 */
  permute(from: readonly number[], duration: number): void {
    for (const list of [this.output, this.velocity]) list.set(from.map((source) => list[source]));
    this.trigger(duration);
  }

  /** 把 target 就地改成混合后的值。 */
  update(target: Float64Array, dt: number): void {
    if (this.pending > 0 && this.primed) this.capture(target, dt);
    this.pending = 0;
    this.elapsed += dt;
    for (let i = 0; i < target.length; i++) {
      if (this.elapsed < this.duration) target[i] += this.decay(i);
      this.velocity[i] = this.primed ? (target[i] - this.output[i]) / dt : 0;
      this.output[i] = target[i];
    }
    this.primed = true;
  }

  private capture(target: Float64Array, dt: number): void {
    this.duration = this.pending;
    this.elapsed = -dt;
    for (let i = 0; i < target.length; i++) {
      // 从上一次输出按原速度再走一步，才是「没换动作的话现在该在哪」。
      this.offset[i] = this.output[i] + this.velocity[i] * dt - target[i];
      this.offsetVelocity[i] = this.velocity[i];
    }
  }

  /** 五次多项式：起点位置和速度给定、加速度为 0，终点三者全为 0。 */
  private decay(i: number): number {
    const x0 = this.offset[i];
    const v0 = this.offsetVelocity[i] * this.duration;
    const t = this.elapsed / this.duration;
    const a = -6 * x0 - 3 * v0;
    const b = 15 * x0 + 8 * v0;
    const c = -10 * x0 - 6 * v0;
    return x0 + v0 * t + t ** 3 * (c + t * (b + t * a));
  }
}
