import { FIXED_STEP } from '#engine';
import { z } from 'zod';
import { DEGREES } from '../math/scalar.ts';
import { springTo } from '../dynamics/dampedSpring.ts';
import { orientation, rotate, UP, type Vec3, vec3, yawDirection, yawRotation } from '../math/vector.ts';
import type { ChannelLayout } from '../rig/channels.ts';
import type { Pose } from '../rig/pose.ts';

const tuning = z.strictObject({ frequency: z.number().positive(), damping: z.number().min(0) });

/** 吊在一个点下面的身体。引用的通道都在 rig 的 params 里定义。 */
export const suspensionSchema = z.strictObject({
  /** 连着吊点的那条链；它的根就是身体上的挂点。 */
  tentacle: z.string(),
  /** 链子放多长，米。 */
  length: z.string(),
  /** 自己荡：想偏到左右、前后多少度，使几成劲。 */
  side: z.string(),
  front: z.string(),
  drive: z.string(),
  /** 使满劲时跟得多快，赫兹。 */
  power: z.number().positive(),
  /** 挨一单位冲击，荡起来多快，米/秒。 */
  impulse: z.number().min(0).default(0),
  /** 摆动的阻力，1/秒。 */
  drag: z.number().min(0),
  /** 收放链子时上下弹。 */
  bounce: tuning,
  /** 身体比链子晚多少歪过去。 */
  tilt: tuning,
});

export type SuspensionConfig = z.output<typeof suspensionSchema>;

const GRAVITY = 9.8;
/** 链子最短，米。 */
const SHORTEST = 0.05;
/** 自己使劲时不光往那边拽，也刹得住：阻尼按使劲的快慢算，不会越荡越高翻到梁上去。 */
const STEADY = 1.3;
/** 一次算这么久，秒：闲着的怪几步并成一步走，一口气算完会越晃越大。 */
const SWING_STEP = FIXED_STEP * 2;

/** 摆：重力往回拉，吊点一动它就荡，自己也能使劲荡。力气用完，剩下的全是惯性。 */
export class Suspension {
  readonly config: SuspensionConfig;
  /** 身体上的挂点此刻在哪，世界坐标。 */
  readonly bob: Vec3 = [0, 0, 0];
  private readonly channels: Readonly<Record<'length' | 'side' | 'front' | 'drive', number>>;
  private readonly before: Vec3 = [0, 0, 0];
  private readonly up: Vec3 = [...UP];
  private readonly upVelocity: Vec3 = [0, 0, 0];
  private length = 0;
  private lengthVelocity = 0;
  private active = false;
  /** 上一步走了多久，秒；before 到 bob 就是这么久挪的。 */
  private stepped = FIXED_STEP;

  constructor(config: SuspensionConfig, channels: ChannelLayout) {
    this.config = config;
    this.channels = {
      length: channels.indexOf(config.length),
      side: channels.indexOf(config.side),
      front: channels.indexOf(config.front),
      drive: channels.indexOf(config.drive),
    };
  }

  /** 没吊着的时候只记住挂点在哪，等会儿吊上去时从这里荡起。 */
  rest(bob: Readonly<Vec3>): void {
    vec3.copy(this.bob, this.before);
    vec3.copy(bob as Vec3, this.bob);
    this.stand();
    this.active = false;
  }

  /** 摆正，不带歪过去的劲。 */
  private stand(): void {
    vec3.copy(UP as Vec3, this.up);
    vec3.zero(this.upVelocity);
    this.lengthVelocity = 0;
  }

  /** 一出场就静静吊着。 */
  settle(anchor: Readonly<Vec3>, values: ArrayLike<number>): void {
    this.length = values[this.channels.length];
    vec3.addScaled(anchor as Vec3, UP as Vec3, -this.length, this.bob);
    vec3.copy(this.bob, this.before);
    this.stand();
    this.active = true;
  }

  /** 挨了一下，顺着力荡出去。 */
  push(force: Readonly<Vec3>): void {
    vec3.addScaled(this.before, force as Vec3, -this.config.impulse * this.stepped, this.before);
  }

  update(anchor: Readonly<Vec3>, yaw: number, values: ArrayLike<number>, dt: number): void {
    if (!this.active) {
      this.length = Math.max(vec3.distance(anchor as Vec3, this.bob), SHORTEST);
      this.lengthVelocity = 0;
      this.active = true;
    }
    const steps = Math.max(1, Math.round(dt / SWING_STEP));
    for (let i = 0; i < steps; i++) this.swing(anchor, yaw, values, dt / steps);
  }

  private swing(anchor: Readonly<Vec3>, yaw: number, values: ArrayLike<number>, dt: number): void {
    const { channels, config } = this;
    const chain = { value: this.length, velocity: this.lengthVelocity };
    const { value, velocity: stretching } = springTo(values[channels.length], chain, config.bounce, dt);
    this.length = Math.max(SHORTEST, value);
    this.lengthVelocity = stretching;

    const force: Vec3 = [0, -GRAVITY, 0];
    const wanted = this.wanted(anchor, yaw, values);
    const effort = Math.max(0, values[channels.drive]);
    const drive = effort * (2 * Math.PI * config.power) ** 2;
    vec3.addScaled(force, vec3.sub(wanted, this.bob), drive, force);
    const velocity = vec3.scale(
      vec3.sub(this.bob, this.before),
      Math.exp(-(config.drag + STEADY * Math.sqrt(drive)) * dt) / this.stepped,
    );
    this.stepped = dt;
    vec3.copy(this.bob, this.before);
    vec3.addScaled(velocity, force, dt, velocity);
    vec3.addScaled(this.bob, velocity, dt, this.bob);
    const direction = vec3.normalize(vec3.sub(this.bob, anchor as Vec3));
    vec3.addScaled(anchor as Vec3, direction, this.length, this.bob);
    this.lean(vec3.negate(direction), dt);
  }

  /** 把整只怪摆到挂点下面。socket 是挂点在模型里的静止位置。 */
  place(pose: Pose, socket: Readonly<Vec3>, yaw: number): void {
    const rotation = orientation(vec3.normalize(this.up), yawDirection(yaw));
    pose.originRotation.splice(0, 4, ...rotation);
    vec3.sub(this.bob, rotate(socket, rotation), pose.originPosition);
  }

  private wanted(anchor: Readonly<Vec3>, yaw: number, values: ArrayLike<number>): Vec3 {
    const side = Math.tan(values[this.channels.side] * DEGREES);
    const front = Math.tan(values[this.channels.front] * DEGREES);
    const direction = vec3.normalize(rotate([side, -1, front], yawRotation(yaw)));
    return vec3.addScaled(anchor as Vec3, direction, this.length);
  }

  private lean(goal: Vec3, dt: number): void {
    const { up, upVelocity } = this;
    for (let axis = 0; axis < 3; axis++) {
      const tip = { value: up[axis], velocity: upVelocity[axis] };
      ({ value: up[axis], velocity: upVelocity[axis] } = springTo(goal[axis], tip, this.config.tilt, dt));
    }
  }
}
