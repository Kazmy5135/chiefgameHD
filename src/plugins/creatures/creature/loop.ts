import { z } from 'zod';
import { DEGREES, lerp, saturate, wrapAngle } from '../math/scalar.ts';
import { rotate, unrotate, type Vec3, vec3, yawDirection, yawOf } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';
import type { Rig } from '../rig/rig.ts';

const pair = z.tuple([z.number(), z.number()]);
const distances = z.tuple([z.number().positive(), z.number().positive()]);

/**
 * 身上能让长条的怪盘着的一圈。站着时贴在身子底下，跟着骨头晃；
 * 身子压到地上时底下没地方了，这一圈就摊到外面，从一条条腿上搭过去。
 */
export const loopSchema = z.strictObject({
  /** 成对的值是「站着 → 压到地上」。 */
  radius: distances,
  /** 站着时相对骨头多高、压下来以后离地多高，米。 */
  height: pair,
  /** 压下来以后要跨过去的腿：哪些骨头，跨多高，前后各让出多少度。 */
  over: z.strictObject({ bones: z.string(), height: z.number(), spread: z.number().positive() }),
  /** 压下来几成看哪个通道：从 0 到 full。 */
  lowered: z.strictObject({ channel: z.string(), full: z.number() }),
});

export type LoopConfig = z.output<typeof loopSchema>;

/** 此刻的一圈，世界坐标。角度从宿主正前方量起，往左为正，跟着宿主转。 */
export interface Loop {
  readonly radius: number;
  at(angle: number): Vec3;
  /** 这个位置在宿主的哪个方向，水平离多远。 */
  locate(position: Readonly<Vec3>): { angle: number; distance: number };
}

/** 照宿主此刻的姿态把一圈摆出来。骨头和通道只在开头找一次。 */
export class LoopReader {
  private readonly config: LoopConfig;
  private readonly center: Readonly<Vec3>;
  private readonly bone: number;
  private readonly legs: readonly number[];
  private readonly channel: number;

  constructor(config: LoopConfig, place: { bone: string; center: Readonly<Vec3> }, rig: Rig) {
    const { skeleton, channels } = rig;
    this.config = config;
    this.center = place.center;
    this.bone = skeleton.indexOf(place.bone);
    this.legs = skeleton.match(config.over.bones).map((name) => skeleton.indexOf(name));
    this.channel = channels.indexOf(config.lowered.channel);
  }

  read(pose: Pose, values: ArrayLike<number>): Loop {
    const { radius, height, over, lowered: gauge } = this.config;
    const lowered = saturate(values[this.channel] / gauge.full);
    const locate = (point: Readonly<Vec3>): { angle: number; distance: number } => {
      const local = unrotate(vec3.sub(point as Vec3, pose.originPosition), pose.originRotation);
      return { angle: yawOf(local), distance: Math.hypot(local[0], local[2]) };
    };
    const legs = this.legs.map((leg) => locate(pose.worldPosition[leg]).angle);
    const spread = over.spread * DEGREES;
    const crest = (angle: number): number =>
      Math.max(0, ...legs.map((leg) => 1 - (wrapAngle(angle - leg) / spread) ** 2)) ** 2;
    const at = (angle: number): Vec3 => {
      const outward = yawDirection(angle);
      const under = vec3.addScaled(this.center as Vec3, outward, radius[0]);
      under[1] += height[0];
      const hanging = vec3.add(pose.worldPosition[this.bone], rotate(under, pose.worldRotation[this.bone]));
      if (lowered === 0) return hanging;
      const around = vec3.scale(outward, radius[1]);
      around[1] = lerp(height[1], over.height, crest(angle));
      const draped = vec3.add(pose.originPosition, rotate(around, pose.originRotation));
      return vec3.lerp(hanging, draped, lowered);
    };
    return { radius: lerp(...radius, lowered), at, locate };
  }
}
