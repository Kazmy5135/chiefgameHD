import { clamp } from '../math/scalar.ts';
import { orientation, type Quat, quat, rotate, type Vec3, vec3 } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';
import type { GraspConfig } from '../rig/rigSchema.ts';
import type { Rig } from '../rig/rig.ts';

/** 手臂最多伸到全长的几成，留一点弯，肘不会一下子弹直。 */
const STRAIGHTEST = 0.985;
/** 权重低于它就当没在抓。 */
const IDLE = 1e-3;

/** 两段的手臂弯过去，手心贴住身上的某一处，那一处动，手跟着动。 */
export class Grasp {
  /** 上一步手心离该贴的地方多远，米；测试和调参用。 */
  error = 0;
  private readonly config: GraspConfig;
  private readonly weight: number;
  private readonly upper: number;
  private readonly fore: number;
  private readonly hand: number;
  private readonly target: number;
  /** 手掌相对被抓的那根骨头的朝向。 */
  private readonly facing: Quat;
  private readonly lengths: readonly [number, number];

  constructor(rig: Rig, config: GraspConfig) {
    const { skeleton, channels } = rig;
    this.config = config;
    this.weight = channels.indexOf(config.weight);
    [this.upper, this.fore, this.hand] = config.arm.map((bone) => skeleton.indexOf(bone));
    this.target = skeleton.indexOf(config.on);
    this.facing = orientation(vec3.negate(config.palmDirection), config.fingerDirection);
    this.lengths = [vec3.length(skeleton.offset[this.fore]), vec3.length(skeleton.offset[this.hand])];
  }

  /** pose 里先是动作给的手臂，出来按 weight 弯到抓点上。父骨头和抓点要已经是最新的。 */
  solve(pose: Pose, values: ArrayLike<number>): void {
    const weight = clamp(values[this.weight], 0, 1);
    this.error = 0;
    if (weight < IDLE) return;
    const { upper, fore, hand, target, config, lengths } = this;
    const { worldPosition, worldRotation } = pose;
    const grip = vec3.add(worldPosition[target], rotate(config.at, worldRotation[target]));
    const turned = quat.slerp(worldRotation[hand], quat.mul(worldRotation[target], this.facing), weight);
    const wrist = vec3.sub(grip, rotate(config.palm, turned));
    vec3.lerp(worldPosition[hand], wrist, weight, wrist);

    const shoulder = [...worldPosition[upper]];
    const side = rotate(config.elbowDirection, pose.originRotation);
    const pole = vec3.lerp(vec3.sub(worldPosition[fore], shoulder), side, weight);
    const elbow = bend(shoulder, wrist, pole, lengths);
    point(pose, upper, fore, vec3.sub(elbow, shoulder));
    point(pose, fore, hand, vec3.sub(wrist, worldPosition[fore]));
    face(pose, hand, turned);
    const palm = vec3.add(worldPosition[hand], rotate(config.palm, worldRotation[hand]));
    if (weight > 1 - IDLE) this.error = vec3.distance(palm, grip);
  }
}

/** 肘在哪：两段长度定下它在一个圆上，pole 定下在圆的哪一边。 */
function bend(shoulder: Vec3, wrist: Vec3, pole: Vec3, [a, b]: readonly [number, number]): Vec3 {
  const reach = vec3.sub(wrist, shoulder);
  const distance = clamp(vec3.length(reach), Math.abs(a - b) + 0.01, (a + b) * STRAIGHTEST);
  const along = vec3.normalize(reach);
  const across = vec3.normalize(vec3.addScaled(pole, along, -vec3.dot(pole, along)));
  const u = (a * a + distance * distance - b * b) / (2 * distance);
  const v = Math.sqrt(Math.max(0, a * a - u * u));
  return vec3.addScaled(vec3.addScaled(shoulder, along, u), across, v);
}

/** 用最小的转动让 bone 指向 child 的那一头转到 direction。 */
function point(pose: Pose, bone: number, child: number, direction: Vec3): void {
  const current = rotate(pose.skeleton.offset[child], pose.worldRotation[bone]);
  const turn = quat.rotationTo(vec3.normalize(current), vec3.normalize(direction));
  face(pose, bone, quat.mul(turn, pose.worldRotation[bone]));
  pose.updateBone(child);
}

function face(pose: Pose, bone: number, rotation: Quat): void {
  const parent = pose.skeleton.parents[bone];
  const parentRotation = parent < 0 ? pose.originRotation : pose.worldRotation[parent];
  quat.normalize(quat.mul(quat.conjugate(parentRotation), rotation), pose.rotation[bone]);
  pose.updateBone(bone);
}
