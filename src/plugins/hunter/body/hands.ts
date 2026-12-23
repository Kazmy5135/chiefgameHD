import {
  bendJoint,
  DEGREES,
  faceBone,
  lerp,
  pointBone,
  type Pose,
  quat,
  saturate,
  smoothstep,
  type Quat,
  type Rig,
  rotate,
  unrotate,
  type Vec3,
  vec3,
} from '../../creatures/kit.ts';
import type { HunterConfig } from '../hunterSchema.ts';
import type { HunterState } from '../hunterState.ts';

const FAINT = 1e-3;
/** 够场景里的把手时，手肘朝向几成听配置，其余顺着动作；扶柄时全听动作，举过头顶才不会翻肘。 */
const ELBOW_SHARE = 0.5;

interface Arm {
  readonly side: 'l' | 'r';
  readonly bones: readonly [number, number, number];
  /** 拳心相对手骨头的位置，和握着的柄朝哪。 */
  readonly palm: Readonly<Vec3>;
  readonly elbow: Readonly<Vec3>;
  readonly lengths: readonly [number, number];
}

/** 握着的柄静止时都朝前。 */
const SHAFT: Vec3 = [0, 0, 1];

/** 手上的几件事：握住场景里的把手，双手抡时扶住锤柄，前臂跟着手腕拧一半，武器收起来、甩出去。 */
export class Hands {
  private readonly rig: Rig;
  private readonly config: HunterConfig;
  private readonly arms: readonly Arm[];
  private readonly weight: number;
  /** 收起来的武器上一步该朝哪；移到一半时不换边。 */
  private readonly stowed = new Map<number, Quat>();

  constructor(rig: Rig, config: HunterConfig) {
    const { skeleton, channels } = rig;
    this.rig = rig;
    this.config = config;
    this.weight = channels.indexOf(config.reach.weight);
    this.arms = Object.entries(config.reach.arms).map(([side, { bones, grip, elbow }]) => {
      const [upper, fore, hand] = bones.map((bone) => skeleton.indexOf(bone));
      return {
        side: side as 'l' | 'r',
        bones: [upper, fore, hand],
        palm: skeleton.offset[skeleton.indexOf(grip)],
        elbow,
        lengths: [vec3.length(skeleton.offset[fore]), vec3.length(skeleton.offset[hand])],
      };
    });
  }

  /** 收起来的武器从手上移到背上挂着，拿出来再移回手里；甩出去的缩没。在算世界位置之前做。 */
  stow(pose: Pose, values: ArrayLike<number>, hookOut: boolean): void {
    const { skeleton, channels } = this.rig;
    if (hookOut) pose.scale[skeleton.indexOf(this.config.thrown)] = FAINT;
    for (const { bone, at, by, turn } of this.config.stow) {
      const weight = smoothstep(saturate(values[channels.indexOf(by)]));
      if (weight < FAINT) {
        this.stowed.delete(skeleton.indexOf(bone));
        continue;
      }
      const [item, place] = [skeleton.indexOf(bone), skeleton.indexOf(at)];
      pose.updateWorld();
      const parent = skeleton.parents[item];
      const offset = vec3.sub(pose.worldPosition[place], pose.worldPosition[parent]);
      const away = vec3.sub(unrotate(offset, pose.worldRotation[parent]), skeleton.offset[item] as Vec3);
      vec3.scale(away, weight, pose.shift[item]);
      const [x, y, z] = turn.map((angle) => angle * DEGREES);
      const facing = quat.mul(pose.worldRotation[place], quat.fromEuler(x, y, z, 'xyz'));
      const stowed = quat.mul(quat.conjugate(pose.worldRotation[parent]), facing);
      // 手上和背上的朝向差不多正好相反，每步都挑近的那边转会来回翻，所以认准一边。
      const before = this.stowed.get(item) ?? pose.rotation[item];
      if (quat.dot(before, stowed) < 0) quat.scale(stowed, -1, stowed);
      this.stowed.set(item, stowed);
      quat.normalize(quat.lerp(pose.rotation[item], stowed, weight), pose.rotation[item]);
    }
  }

  /** 手心贴到场景里的把手上，手腕朝向还听动作的。 */
  reach(pose: Pose, values: ArrayLike<number>, handles: HunterState['handles']): void {
    const weight = values[this.weight];
    if (weight < FAINT) return;
    for (const arm of this.arms) {
      const handle = handles[arm.side];
      if (handle) {
        const facing = [...pose.worldRotation[arm.bones[2]]];
        extend(pose, arm, { place: handle, facing, weight, elbow: ELBOW_SHARE });
      }
    }
    pose.updateWorld();
  }

  /** 双手抡：空着的手扶到柄上，拳头转到和柄一个方向；柄是圆的，绕着它拧多少听动作的。 */
  support(pose: Pose, values: ArrayLike<number>): void {
    const { skeleton, channels } = this.rig;
    const { arm: side, on, at, by } = this.config.support;
    const weight = values[channels.indexOf(by)];
    if (weight < FAINT) return;
    const arm = this.arms.find((entry) => entry.side === side)!;
    const tool = skeleton.indexOf(on);
    const turn = pose.worldRotation[tool];
    const place = vec3.add(pose.worldPosition[tool], rotate(at, turn));
    const hand = pose.worldRotation[arm.bones[2]];
    const align = quat.rotationTo(rotate(SHAFT, hand), rotate(SHAFT, turn));
    const facing = quat.slerp(hand, quat.mul(align, hand), weight);
    extend(pose, arm, { place, facing, weight, elbow: 0 });
    pose.updateWorld();
  }

  /** 前臂正中那根骨头跟着手腕拧几成，袖口才不会绞成麻花。 */
  twist(pose: Pose, values: ArrayLike<number>): void {
    const { skeleton, channels } = this.rig;
    for (const { bone, channel, axis, share } of this.config.twists) {
      const index = skeleton.indexOf(bone);
      const angle = lerp(0, values[channels.indexOf(channel)], share) * DEGREES;
      quat.fromAxisAngle(vec3.normalize(axis), angle, pose.rotation[index]);
    }
  }
}

interface Grab {
  readonly place: Readonly<Vec3>;
  readonly facing: Quat;
  /** 够几成；手肘几成听配置。 */
  readonly weight: number;
  readonly elbow: number;
}

/** 两节手臂弯过去，让拳心到 place、手朝 facing。 */
function extend(
  pose: Pose,
  { bones: [upper, fore, hand], palm, elbow, lengths }: Arm,
  { place, facing, weight, elbow: share }: Grab,
): void {
  const wrist = vec3.sub(place as Vec3, rotate(palm, facing));
  vec3.lerp(pose.worldPosition[hand], wrist, weight, wrist);
  const shoulder = [...pose.worldPosition[upper]];
  const bent = vec3.sub(pose.worldPosition[fore], shoulder);
  const pole = vec3.lerp(bent, rotate(elbow, pose.originRotation), weight * share);
  const joint = bendJoint(shoulder, wrist, pole, lengths);
  pointBone(pose, upper, fore, vec3.sub(joint, shoulder));
  pointBone(pose, fore, hand, vec3.sub(wrist, pose.worldPosition[fore]));
  faceBone(pose, hand, facing);
}
