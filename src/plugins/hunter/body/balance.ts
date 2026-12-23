import {
  clamp,
  DEGREES,
  follow,
  SpringBank,
  unrotate,
  type Vec3,
  vec3,
  wrapAngle,
} from '../../creatures/kit.ts';
import type { HunterConfig } from '../hunterSchema.ts';
import type { Footfall, Stride, StrideRoot } from '../stride/stride.ts';

/** 重心带出来的位移（米）和倾斜（度），加在这些通道上。 */
const CHANNELS = ['body.x', 'body.y', 'body.pitch', 'body.roll', 'body.yaw'] as const;
const LIMITS = [0.12, 0.14, 20, 14, 50];
/** 加速度先滤一下，玩法给的速度一格一格跳，身子不能跟着抖。 */
const SMOOTHING = 10;
/** 玩法能一步停住，身子最多按这么大的加速度倾，米/秒²。 */
const HARDEST = 14;
/** 过了这个角度就算倒着走，胯往反方向拧。 */
const SIDEWAYS = 100;

/**
 * 分量：起步前倾、急停后仰、拐弯往里压、落脚一沉、重心挪到踩着的脚上，横着走时胯先拧过去。
 * 只动胯以上，脚由步伐钉着，所以不会滑。
 */
export class Balance {
  private readonly config: HunterConfig['weight'];
  private readonly springs: SpringBank;
  private readonly goal = new Float64Array(CHANNELS.length);
  private readonly acceleration: Vec3 = [0, 0, 0];
  private readonly before: Vec3 = [0, 0, 0];
  private settled = false;

  constructor(config: HunterConfig['weight']) {
    this.config = config;
    const tuning = { frequency: config.frequency, damping: config.damping, response: 0 };
    this.springs = new SpringBank(
      CHANNELS.map(() => tuning),
      LIMITS.map((limit) => -limit),
      LIMITS,
    );
  }

  static readonly channels = CHANNELS;

  get offsets(): Float64Array {
    return this.springs.value;
  }

  update(root: StrideRoot, stride: Stride, footfalls: readonly Footfall[], dt: number): void {
    const { lean, pace, bank, shift, footfall } = this.config;
    if (!this.settled) vec3.copy(root.velocity as Vec3, this.before);
    this.settled = true;
    const change = vec3.scale(vec3.sub(root.velocity as Vec3, this.before), 1 / dt);
    vec3.copy(root.velocity as Vec3, this.before);
    vec3.lerp(this.acceleration, change, follow(SMOOTHING, dt), this.acceleration);
    const [side, , forward] = unrotate(this.acceleration, root.rotation).map((value) =>
      clamp(value, -HARDEST, HARDEST),
    );
    const [across, , ahead] = unrotate(root.velocity as Vec3, root.rotation);
    const [left, right] = stride.feet;
    const loaded = (left.swing ? 0 : 1) - (right.swing ? 0 : 1);
    this.goal[0] = loaded * shift * 0.14 * stride.moving;
    this.goal[2] = ahead * pace + forward * lean;
    // 绕 +Z 正转是往 -X 倒；向心加速度朝哪边，人就往哪边压。
    this.goal[3] = -(across * pace + side * lean + root.yawRate * ahead * bank);
    this.goal[4] = this.hips(root, Math.hypot(across, ahead));
    for (const { strength } of footfalls) this.springs.velocity[1] -= footfall * strength;
    this.springs.update(this.goal, dt);
  }

  /** 横着走、斜着走时胯往走的方向拧，倒着走拧到反面。 */
  private hips({ velocity, yaw }: StrideRoot, speed: number): number {
    if (speed < 0.3) return 0;
    const travel = wrapAngle(Math.atan2(velocity[0], velocity[2]) - yaw) / DEGREES;
    const turned = Math.abs(travel) > SIDEWAYS ? travel - Math.sign(travel) * 180 : travel;
    return clamp(turned, -this.config.hips, this.config.hips);
  }
}
