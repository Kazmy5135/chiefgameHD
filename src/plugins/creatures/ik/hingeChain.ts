import { clamp } from '../math/scalar.ts';

export interface Hinge {
  /** 静止时这一段的方向角，弧度，在平面里从 u 轴往 v 轴量。 */
  readonly bindAngle: number;
  readonly length: number;
  readonly min: number;
  readonly max: number;
}

const ITERATIONS = 40;
/** 够近就停，米。 */
const TOLERANCE = 1e-4;
/** 一轮变化不到这么多，说明已经顶在极限上，不用再试。 */
const STALLED = 1e-6;
const DAMPING = 1e-4;
/** 每次求解先往偏好姿态靠一小步，几帧之内到位；一次靠到底会看到末节突然翻转。 */
const RELAX_ITERATIONS = 1;
const RELAX = 0.12;
/** 单轮单关节最多转多少，防止在伸直附近乱跳。 */
const MAX_STEP = 0.35;
/** 一个固定步里关节最多转多少，弧度，约每秒 5 圈。解有几种弯法时，靠它一路转过去而不是一帧翻过去。 */
const MAX_TURN = 0.55;

/**
 * 平面里任意节数的铰链 IK，两节就是普通的膝盖。
 * 阻尼最小二乘，从上一帧的解接着解，所以连续、不会突然换个弯法；
 * 每一轮都压回关节范围，碰到极限的关节退出，由其余关节接着凑。
 *
 * 弯曲量 flex：第一个是第一段的方向角，其余是比上一段往下弯了多少。
 */
export class HingeChain {
  readonly flex: Float64Array;
  /** 每一段的方向角。 */
  readonly angles: Float64Array;
  private readonly hinges: readonly Hinge[];
  private readonly preferredTip: number;
  private wantedTip: number;
  private readonly jointU: Float64Array;
  private readonly jointV: Float64Array;
  private readonly step: Float64Array;
  private readonly locked: Uint8Array;
  /** 这一步里允许的范围：关节极限和最高转速取交集。 */
  private readonly lower: Float64Array;
  private readonly upper: Float64Array;

  constructor(hinges: readonly Hinge[], preferredTip: number) {
    this.hinges = hinges;
    this.preferredTip = preferredTip;
    this.wantedTip = preferredTip;
    const count = hinges.length;
    this.flex = Float64Array.from(hinges, ({ bindAngle, min, max }, i) =>
      clamp(i === 0 ? bindAngle : hinges[i - 1].bindAngle - bindAngle, min, max),
    );
    this.angles = new Float64Array(count);
    this.jointU = new Float64Array(count + 1);
    this.jointV = new Float64Array(count + 1);
    this.step = new Float64Array(count);
    this.locked = new Uint8Array(count);
    this.lower = new Float64Array(count);
    this.upper = new Float64Array(count);
    this.beginStep();
    this.forward();
  }

  get tip(): readonly [number, number] {
    const last = this.hinges.length;
    return [this.jointU[last], this.jointV[last]];
  }

  /** 每个固定步开始时调一次；同一步里可以反复 solve。 */
  beginStep(): void {
    this.hinges.forEach(({ min, max }, i) => {
      this.lower[i] = Math.max(min, this.flex[i] - MAX_TURN);
      this.upper[i] = Math.min(max, this.flex[i] + MAX_TURN);
    });
  }

  /** 返回末端离目标还差多少米。curl 是末节这会儿比平常的朝向再往下扣多少，弧度。 */
  solve(u: number, v: number, curl = 0): number {
    this.wantedTip = this.preferredTip - curl;
    let error = this.distance(u, v);
    for (let i = 0; i < ITERATIONS; i++) {
      const relax = i < RELAX_ITERATIONS;
      if (!relax && error < TOLERANCE) break;
      this.iterate(u, v, relax ? RELAX : 0);
      this.forward();
      const previous = error;
      error = this.distance(u, v);
      if (!relax && Math.abs(previous - error) < STALLED) break;
    }
    return error;
  }

  private distance(u: number, v: number): number {
    const [tipU, tipV] = this.tip;
    return Math.hypot(u - tipU, v - tipV);
  }

  private forward(): void {
    let angle = 0;
    for (let i = 0; i < this.hinges.length; i++) {
      angle = i === 0 ? this.flex[0] : angle - this.flex[i];
      this.angles[i] = angle;
      this.jointU[i + 1] = this.jointU[i] + Math.cos(angle) * this.hinges[i].length;
      this.jointV[i + 1] = this.jointV[i] + Math.sin(angle) * this.hinges[i].length;
    }
  }

  private iterate(u: number, v: number, relax: number): void {
    this.locked.fill(0);
    // 每锁住一个越界的关节就重解一次，最多每个关节一次。
    for (let pass = 0; pass <= this.hinges.length; pass++) {
      this.leastSquares(u, v, relax);
      if (!this.lockViolations()) break;
    }
    for (let i = 0; i < this.flex.length; i++) {
      this.flex[i] = clamp(this.flex[i] + this.step[i], this.lower[i], this.upper[i]);
    }
  }

  /** 末端随第 i 个弯曲量变化的方向：绕该关节转，第一个是往上抬，其余是往下弯。 */
  private gradient(i: number): [number, number] {
    const [tipU, tipV] = this.tip;
    const sign = i === 0 ? 1 : -1;
    return [-sign * (tipV - this.jointV[i]), sign * (tipU - this.jointU[i])];
  }

  private leastSquares(u: number, v: number, relax: number): void {
    const count = this.flex.length;
    const [tipU, tipV] = this.tip;
    let errorU = u - tipU;
    let errorV = v - tipV;
    const tipError = this.angles[count - 1] - this.wantedTip;
    let uu = DAMPING;
    let uv = 0;
    let vv = DAMPING;
    for (let i = 0; i < count; i++) {
      this.step[i] = 0;
      if (this.locked[i]) continue;
      const [du, dv] = this.gradient(i);
      uu += du * du;
      uv += du * dv;
      vv += dv * dv;
      // 只让末节关节去凑末节朝向，它引起的位移由下面的最小二乘补回来。
      if (i === count - 1 && count > 2) {
        this.step[i] = relax * tipError;
        errorU -= du * this.step[i];
        errorV -= dv * this.step[i];
      }
    }
    const determinant = uu * vv - uv * uv;
    const forceU = (vv * errorU - uv * errorV) / determinant;
    const forceV = (uu * errorV - uv * errorU) / determinant;
    for (let i = 0; i < count; i++) {
      if (this.locked[i]) continue;
      const [du, dv] = this.gradient(i);
      this.step[i] = clamp(this.step[i] + du * forceU + dv * forceV, -MAX_STEP, MAX_STEP);
    }
  }

  private lockViolations(): boolean {
    let found = false;
    for (let i = 0; i < this.flex.length; i++) {
      const min = this.lower[i];
      const max = this.upper[i];
      const next = this.flex[i] + this.step[i];
      const outward = (this.flex[i] <= min && next < min) || (this.flex[i] >= max && next > max);
      if (!outward || this.locked[i]) continue;
      this.locked[i] = 1;
      found = true;
    }
    return found;
  }
}
