import { SpringBank } from '../dynamics/springBank.ts';
import { DEGREES, saturate } from '../math/scalar.ts';
import { type Vec3, unrotate, vec3 } from '../math/vector.ts';
import type { Foot, Footfall, RootMotion } from './gait.ts';
import type { SwayConfig } from './gaitSchema.ts';

/** 身体的附加位移（米）和倾斜（度），顺序同 SWAY_CHANNELS。 */
export const SWAY_CHANNELS = ['body.x', 'body.y', 'body.z', 'body.pitch', 'body.roll'] as const;
const LIMITS = [0.4, 0.3, 0.4, 14, 14];

/** 加速度先滤一下，速度的小锯齿不会让身体发抖。 */
const ACCELERATION_BLEND = 0.15;

/**
 * 把脚步变成身体的分量感：落脚一沉，重心挪向踩着地的脚，抬脚一侧塌下去，起步后仰、刹车前倾。
 * 脚是钉在地上的，所以身体怎么晃都由腿的 IK 吸收，不会打滑。
 */
export class BodySway {
  private readonly config: SwayConfig;
  private readonly springs: SpringBank;
  private readonly goal = new Float64Array(SWAY_CHANNELS.length);
  private readonly previousVelocity: Vec3 = [0, 0, 0];
  private readonly acceleration: Vec3 = [0, 0, 0];

  constructor(config: SwayConfig) {
    this.config = config;
    const tuning = { frequency: config.frequency, damping: config.damping, response: 0 };
    this.springs = new SpringBank(
      SWAY_CHANNELS.map(() => tuning),
      LIMITS.map((limit) => -limit),
      LIMITS,
    );
  }

  get offsets(): Float64Array {
    return this.springs.value;
  }

  update(root: RootMotion, feet: readonly Foot[], footfalls: readonly Footfall[], dt: number): void {
    this.trackAcceleration(root, dt);
    const { shift, tilt } = this.balance(root, feet);
    this.goal[0] = shift[0];
    this.goal[2] = shift[2];
    const slope = groundTilt(root, feet);
    this.goal[3] = slope[0] + tilt[0] - this.acceleration[2] * this.config.lean;
    this.goal[4] = slope[1] + tilt[2] + this.acceleration[0] * this.config.lean;
    for (const { strength } of footfalls) this.springs.velocity[1] -= this.config.footfall * strength;
    this.springs.update(this.goal, dt);
  }

  private trackAcceleration(root: RootMotion, dt: number): void {
    const change = vec3.scale(vec3.sub(root.velocity as Vec3, this.previousVelocity), 1 / dt);
    vec3.copy(root.velocity as Vec3, this.previousVelocity);
    vec3.lerp(this.acceleration, unrotate(change, root.rotation), ACCELERATION_BLEND, this.acceleration);
  }

  /** 哪些脚悬空、哪些快要抬，决定重心往哪边挪、往哪边塌。 */
  private balance(root: RootMotion, feet: readonly Foot[]): { shift: Vec3; tilt: Vec3 } {
    const all: Vec3 = [0, 0, 0];
    const support: Vec3 = [0, 0, 0];
    const unsupported: Vec3 = [0, 0, 0];
    const sagging = 1 - saturate(spread(feet) / LEVEL);
    let planted = 0;
    let grounded = 0;
    for (const foot of feet) {
      if (foot.airborne) continue;
      const local = unrotate(vec3.sub(foot.position, root.position as Vec3), root.rotation);
      vec3.add(all, local, all);
      grounded++;
      const sag = foot.swing ? this.config.tilt : -this.config.brace * foot.unloading;
      vec3.addScaled(unsupported, vec3.normalize([local[0], 0, local[2]]), sag * sagging, unsupported);
      const load = foot.swing ? 0 : 1 - foot.unloading;
      vec3.addScaled(support, local, load, support);
      planted += load;
    }
    if (planted === 0 || planted === grounded) return { shift: [0, 0, 0], tilt: [0, 0, 0] };
    const toSupport = vec3.sub(vec3.scale(support, 1 / planted), vec3.scale(all, 1 / grounded));
    return {
      shift: vec3.scale(toSupport, this.config.shift),
      // 右手系：往 +Z 塌是绕 +X 转，往 +X 塌是绕 -Z 转。
      tilt: [unsupported[2] / grounded, 0, -unsupported[0] / grounded],
    };
  }
}

/** 踩着的脚高低差到这么多，抬脚那侧就不再往下塌，米：塌了脚更提不过台沿。 */
const LEVEL = 0.6;

/** 脚踩在哪；迈着的算它要过的那个高度，不然高处那只脚一抬，身体就跟着往下歪。 */
const standing = ({ swing, position: [x, y, z] }: Foot): Vec3 => [x, swing?.level ?? y, z];

function spread(feet: readonly Foot[]): number {
  const heights = feet.filter(({ airborne }) => !airborne).map((foot) => standing(foot)[1]);
  return heights.length === 0 ? 0 : Math.max(...heights) - Math.min(...heights);
}

/** 脚下一高一低时身体跟着倾几成（顺便换成度），剩下的靠腿一曲一伸找平。 */
const FOLLOW_GROUND = 0.6 / DEGREES;

/** 脚下一高一低时身体该倾多少，度：[俯仰, 侧倾]。 */
function groundTilt(root: RootMotion, feet: readonly Foot[]): [number, number] {
  let xx = 1e-6;
  let zz = 1e-6;
  let xy = 0;
  let zy = 0;
  for (const foot of feet) {
    if (foot.airborne) continue;
    const [x, y, z] = unrotate(vec3.sub(standing(foot), root.position as Vec3), root.rotation);
    xx += x * x;
    zz += z * z;
    xy += x * y;
    zy += z * y;
  }
  return [-Math.atan(zy / zz) * FOLLOW_GROUND, Math.atan(xy / xx) * FOLLOW_GROUND];
}
