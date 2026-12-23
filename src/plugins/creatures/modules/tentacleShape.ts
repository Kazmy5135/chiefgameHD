import type { Random } from '#engine';
import { DEGREES } from '../math/scalar.ts';
import { quat, type Quat, rotate, type Vec3, vec3, yawDirection, yawOf } from '../math/vector.ts';
import { perpendicular } from './curve.ts';
import type { TentacleChannelName, TentacleConfig } from './tentacleSchema.ts';

export type Read = (channel: TentacleChannelName) => number;

/** 三段弯曲各管哪一截，按每节在腕上的位置 0–1。 */
const REGIONS = [
  (u: number) => Math.max(0, 1 - 2 * u),
  (u: number) => 1 - Math.abs(2 * u - 1),
  (u: number) => Math.max(0, 2 * u - 1),
];
/** 侧向的波比上下的小一些、慢一些，合起来是打着旋的，不是在一个平面里晃。 */
const SIDE_WAVE = { share: 0.6, rate: 0.73 };

/** 把几个通道的数变成整条腕各节的方向。没有状态的部分都在这里，滞后和惯性在别处。 */
export class TentacleShape {
  /** 静止时伸出去的水平方向和仰角。 */
  private readonly azimuth: number;
  private readonly sense: number;
  /** 每节分到各段弯曲的几成。 */
  private readonly shares: readonly (readonly number[])[];
  private readonly wave: { readonly rate: number; readonly count: number; phase: number; sidePhase: number };

  /** sense 是 yaw 和 side 正值对应绕竖轴转的方向。 */
  constructor(config: TentacleConfig, homeAzimuth: number, sense: number, random: Random) {
    this.azimuth = homeAzimuth;
    this.sense = sense;
    const last = Math.max(1, config.count - 1);
    this.shares = REGIONS.map((region) => {
      const weights = Array.from({ length: config.count }, (_, i) => region(i / last));
      const total = weights.reduce((sum, weight) => sum + weight, 0) || 1;
      return weights.map((weight) => weight / total);
    });
    this.wave = {
      rate: (2 * Math.PI) / random.range(...config.wave.period),
      count: config.wave.count,
      phase: random.range(0, 2 * Math.PI),
      sidePhase: random.range(0, 2 * Math.PI),
    };
  }

  /**
   * 各节的方向。base 是别处给好的走向（管身沿着走过的路），弯曲叠在它上面；
   * 不给就从根部方向直着伸出去。
   */
  directions(read: Read, base: readonly Vec3[] | undefined, dt: number): Vec3[] {
    this.wave.phase += this.wave.rate * dt;
    this.wave.sidePhase += this.wave.rate * SIDE_WAVE.rate * dt;
    const bends = [read('bend_a'), read('bend_b'), read('bend_c')];
    const sides = [read('side_a'), read('side_b'), read('side_c')];
    const wave = read('wave');
    const root = this.root(read);
    let turn: Quat = quat.identity();
    return this.shares[0].map((_, i, { length }) => {
      const u = i / length;
      const total = (values: readonly number[]): number =>
        values.reduce((sum, value, region) => sum + value * this.shares[region][i], 0);
      const ripple = wave * (0.35 + 0.65 * u);
      const angle = 2 * Math.PI * this.wave.count * u;
      const bend = total(bends) + ripple * Math.sin(this.wave.phase - angle);
      const side = total(sides) + ripple * SIDE_WAVE.share * Math.sin(this.wave.sidePhase - angle);
      const forward = rotate(base?.[i] ?? root.forward, turn);
      const up = perpendicular(rotate(base ? [0, 1, 0] : root.up, turn), forward);
      const lift = quat.fromAxisAngle(vec3.cross(forward, up), bend * DEGREES);
      const swing = quat.fromAxisAngle(up, side * this.sense * DEGREES);
      turn = quat.mul(quat.mul(swing, lift), turn);
      return rotate(base?.[i] ?? root.forward, turn);
    });
  }

  private root(read: Read): { forward: Vec3; up: Vec3 } {
    const outward = yawDirection(this.azimuth + read('yaw') * this.sense * DEGREES);
    const elevation = read('pitch') * DEGREES;
    const [cosine, sine] = [Math.cos(elevation), Math.sin(elevation)];
    return {
      forward: [outward[0] * cosine, sine, outward[2] * cosine],
      up: [-outward[0] * sine, cosine, -outward[2] * sine],
    };
  }
}

/** 静止骨架里第一节朝哪：水平方位和仰角。正上正下的算朝前。 */
export function homeDirection(link: Readonly<Vec3>): { azimuth: number; elevation: number } {
  const flat = Math.hypot(link[0], link[2]);
  return {
    azimuth: flat > 1e-3 * Math.abs(link[1]) ? yawOf(link) : 0,
    elevation: Math.atan2(link[1], flat) / DEGREES,
  };
}

/** 记住最近一段时间每节的方向，让第 i 节用 i 个滞后之前的，力就从根一节节传到梢。 */
export class Delay {
  private readonly history: Vec3[][] = [];
  private readonly capacity: number;

  constructor(seconds: number, dt: number) {
    this.capacity = Math.ceil(seconds / dt) + 2;
  }

  clear(): void {
    this.history.length = 0;
  }

  /** 存进最新的，取出每节晚 lag × i 秒的。 */
  pass(directions: Vec3[], lag: number, dt: number): Vec3[] {
    this.history.unshift(directions);
    if (this.history.length > this.capacity) this.history.pop();
    const last = this.history.length - 1;
    return directions.map((_, i) => {
      const age = Math.min((lag * i) / dt, last);
      const index = Math.floor(age);
      const newer = this.history[index][i];
      const older = this.history[Math.min(index + 1, last)][i];
      return vec3.normalize(vec3.lerp(newer, older, age - index));
    });
  }
}
