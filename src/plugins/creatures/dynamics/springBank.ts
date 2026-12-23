import { clamp } from '../math/scalar.ts';

/** 二阶系统的手感。 */
export interface SpringTuning {
  /** 跟随的快慢，赫兹。越重越低。 */
  readonly frequency: number;
  /** 1 不过冲，小于 1 会晃几下。 */
  readonly damping: number;
  /** 起步：0 慢慢起，1 立刻跟，大于 1 先冲过头，负值先往反方向预备。 */
  readonly response: number;
}

/** 碰到转动极限时反弹掉的速度比例。 */
const RESTITUTION = 0.15;

/** 一组各自独立的二阶弹簧，把目标值变成有滞后、有过冲、有余振的值。 */
export class SpringBank {
  readonly value: Float64Array;
  readonly velocity: Float64Array;
  private readonly previousGoal: Float64Array;
  private readonly tunings: readonly SpringTuning[];
  private readonly min: ArrayLike<number>;
  private readonly max: ArrayLike<number>;

  constructor(tunings: readonly SpringTuning[], min: ArrayLike<number>, max: ArrayLike<number>) {
    this.tunings = tunings;
    this.min = min;
    this.max = max;
    this.value = new Float64Array(tunings.length);
    this.velocity = new Float64Array(tunings.length);
    this.previousGoal = new Float64Array(tunings.length);
  }

  /** 直接放到目标上，不留速度。 */
  reset(goal: ArrayLike<number>): void {
    this.value.set(goal);
    this.previousGoal.set(goal);
    this.velocity.fill(0);
  }

  update(goal: ArrayLike<number>, dt: number): void {
    for (let i = 0; i < this.tunings.length; i++) {
      const { frequency, damping, response } = this.tunings[i];
      const omega = 2 * Math.PI * frequency;
      const k1 = (2 * damping) / omega;
      // 频率相对步长太高时压低刚度，保证不发散。
      const k2 = Math.max(1 / (omega * omega), (dt * dt) / 2 + (dt * k1) / 2, dt * k1);
      const k3 = (response * k1) / 2;
      const goalVelocity = (goal[i] - this.previousGoal[i]) / dt;
      this.previousGoal[i] = goal[i];
      const next = this.value[i] + dt * this.velocity[i];
      this.velocity[i] += (dt * (goal[i] + k3 * goalVelocity - next - k1 * this.velocity[i])) / k2;
      this.value[i] = clamp(next, this.min[i], this.max[i]);
      // 只反弹还在往外冲的速度；这一步已经转头往回走的，不能再翻回去，否则会卡死在极限上。
      const outward = (next - this.value[i]) * this.velocity[i] > 0;
      if (outward) this.velocity[i] *= -RESTITUTION;
    }
  }
}
