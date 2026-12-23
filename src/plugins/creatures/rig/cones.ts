import { DEGREES, lerp, saturate } from '../math/scalar.ts';
import { quat, rotate, type Vec3, vec3 } from '../math/vector.ts';
import type { ChannelLayout } from './channels.ts';
import type { Pose } from './pose.ts';
import type { ConeConfig } from './rigSchema.ts';
import type { Skeleton } from './skeleton.ts';

/** 歪到上限的几成开始越来越费劲，免得撞到头时突然停住。 */
const SOFT_FROM = 0.7;

/** 一根骨头总共能歪多少：几个自由度叠在一起也不会超，绕自己的轴转不受限。 */
export class Cone {
  private readonly bone: number;
  private readonly axis: Vec3;
  private readonly limits: ConeConfig['limits'];
  private readonly by: number | undefined;

  constructor(bone: string, { axis, limits, by }: ConeConfig, skeleton: Skeleton, channels: ChannelLayout) {
    this.bone = skeleton.indexOf(bone);
    this.axis = vec3.normalize(axis);
    this.limits = limits;
    this.by = by === undefined ? undefined : channels.indexOf(by);
  }

  apply(values: ArrayLike<number>, pose: Pose): void {
    const rotation = pose.rotation[this.bone];
    const tilted = rotate(this.axis, rotation);
    const angle = Math.acos(Math.min(1, vec3.dot(this.axis, tilted)));
    const limit = this.limitAt(this.by === undefined ? 0 : values[this.by]) * DEGREES;
    const allowed = soften(angle, limit);
    if (allowed >= angle) return;
    const back = quat.fromAxisAngle(vec3.normalize(vec3.cross(this.axis, tilted)), allowed - angle);
    quat.mul(back, rotation, rotation);
  }

  private limitAt(value: number): number {
    const { limits } = this;
    const next = limits.findIndex(([at]) => at >= value);
    if (next <= 0) return limits.at(next)![1];
    const [[from, before], [to, after]] = [limits[next - 1], limits[next]];
    return lerp(before, after, saturate((value - from) / (to - from)));
  }
}

function soften(angle: number, limit: number): number {
  const free = limit * SOFT_FROM;
  if (angle <= free) return angle;
  const room = limit - free;
  return free + room * Math.tanh((angle - free) / room);
}
