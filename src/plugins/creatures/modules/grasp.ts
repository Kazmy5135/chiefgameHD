import { bendJoint, faceBone, pointBone } from '../ik/twoBone.ts';
import { clamp } from '../math/scalar.ts';
import { orientation, type Quat, quat, rotate, vec3 } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';
import type { GraspConfig } from '../rig/rigSchema.ts';
import type { Rig } from '../rig/rig.ts';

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
    const elbow = bendJoint(shoulder, wrist, pole, lengths);
    pointBone(pose, upper, fore, vec3.sub(elbow, shoulder));
    pointBone(pose, fore, hand, vec3.sub(wrist, worldPosition[fore]));
    faceBone(pose, hand, turned);
    const palm = vec3.add(worldPosition[hand], rotate(config.palm, worldRotation[hand]));
    if (weight > 1 - IDLE) this.error = vec3.distance(palm, grip);
  }
}
