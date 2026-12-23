import { z } from 'zod';
import type { Ground } from '../creature/ground.ts';
import { DEGREES } from '../math/scalar.ts';
import { type Quat, quat, rotate, type Vec3, vec3, yawDirection, yawOf } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';
import type { Skeleton } from '../rig/skeleton.ts';

/** 会搭到地上的肢体：手臂、钳子。身体瘫下来时它们摊在地面上，不插进去。 */
export const layDownSchema = z.strictObject({
  /** 从身子到梢，一节节的关节。 */
  joints: z.array(z.string()).min(1),
  /** 最后一节上最先碰地的几处：指尖、钳尖。 */
  tips: z.array(z.string()).min(1),
  /** 骨头离地至少多高，按肉有多厚，米。 */
  radius: z.number().min(0).default(0),
});

export type LayDownConfig = z.output<typeof layDownSchema>;

/** 梢头离关节正下方不到这一节的几成，就算在正下方，往外倒，不看那一点点偏差。 */
const BENEATH = 0.4;
/** 几个指尖轮着抬，抬几遍。 */
const ROUNDS = 2;
/** 一个固定步里最多多抬、多放多少：碰到地、换个方向倒，都是转过去，不是闪过去。 */
const MAX_TURN = 8 * DEGREES;

/** 一条肢体从根到梢逐节看：下一个关节低于地面，就把这一节往外抬到刚好贴地。 */
export class LayDown {
  private readonly joints: readonly number[];
  private readonly tips: readonly number[];
  private readonly radius: number;
  /** 每个关节动了以后要重算的骨头，父在前。 */
  private readonly carried: readonly (readonly number[])[];
  /** 上一步每一节比动作多转了多少，世界轴。 */
  private readonly lifted: Quat[];

  constructor(joints: readonly number[], tips: readonly number[], radius: number, skeleton: Skeleton) {
    this.joints = joints;
    this.tips = tips;
    this.radius = radius;
    this.carried = joints.map((joint) => subtree(skeleton, joint));
    this.lifted = joints.map(() => quat.identity());
  }

  static of({ joints, tips, radius }: LayDownConfig, skeleton: Skeleton): LayDown {
    const index = (name: string): number => skeleton.indexOf(name);
    return new LayDown(joints.map(index), tips.map(index), radius, skeleton);
  }

  /** 忘掉上一步，从动作给的样子重新来。 */
  reset(): void {
    for (const turn of this.lifted) quat.identity(turn);
  }

  /** pose 的世界变换要先算好；动过的骨头当场更新。limp 是假就慢慢放回动作给的样子。 */
  apply(pose: Pose, ground: Ground, limp = true): void {
    if (!limp && this.lifted.every((turn) => angleOf(turn) < 1e-4)) return;
    // 照身子站的高度找地面，埋得深了也看得见上面的台面
    const floorAt = ([x, y, z]: Readonly<Vec3>): number =>
      ground.project([x, Math.max(y, pose.originPosition[1]), z]).position[1] + this.radius;
    this.joints.forEach((joint, i) => {
      const acted = quat.clone(pose.worldRotation[joint]);
      if (limp) {
        const last = i === this.joints.length - 1;
        const ends = last ? this.tips : [this.joints[i + 1]];
        for (let round = 0; round < (last ? ROUNDS : 1); round++) {
          for (const end of ends) this.raise(pose, i, end, floorAt(pose.worldPosition[end]));
        }
      }
      const wanted = quat.mul(pose.worldRotation[joint], quat.conjugate(acted));
      const lifted = approach(this.lifted[i], wanted);
      this.lifted[i] = lifted;
      this.turnTo(pose, i, quat.mul(lifted, acted));
    });
  }

  /** 转第 i 节，让 end 不低于 floor。 */
  private raise(pose: Pose, i: number, end: number, floor: number): void {
    const from = pose.worldPosition[this.joints[i]];
    const now = vec3.sub(pose.worldPosition[end], from);
    if (from[1] + now[1] >= floor) return;
    const length = vec3.length(now);
    if (length < 1e-4) return;
    const height = Math.min(length, floor - from[1]);
    const spread = Math.sqrt(length ** 2 - height ** 2);
    const out = this.outward(pose, i);
    const lean = Math.max(0, BENEATH * length - Math.hypot(now[0], now[2]));
    const [x, z] = [now[0] + out[0] * lean, now[2] + out[2] * lean];
    const flat = Math.hypot(x, z) || 1;
    const laid: Vec3 = [(x / flat) * spread, height, (z / flat) * spread];
    const turn = quat.rotationTo(vec3.normalize(now), vec3.normalize(laid));
    this.turnTo(pose, i, quat.mul(turn, pose.worldRotation[this.joints[i]]));
  }

  /** 这一节接在哪个方向上；第一节照身子朝哪。 */
  private outward(pose: Pose, i: number): Vec3 {
    const before = i > 0 ? this.joints[i - 1] : pose.skeleton.parents[this.joints[0]];
    const along = vec3.sub(pose.worldPosition[this.joints[i]], pose.worldPosition[Math.max(before, 0)]);
    const forward = Math.hypot(along[0], along[2]) > 1e-3 ? along : rotate([0, 0, 1], pose.originRotation);
    return yawDirection(yawOf(forward));
  }

  private turnTo(pose: Pose, i: number, world: Quat): void {
    const joint = this.joints[i];
    const parent = pose.skeleton.parents[joint];
    const base = parent < 0 ? pose.originRotation : pose.worldRotation[parent];
    quat.mul(quat.conjugate(base), world, pose.rotation[joint]);
    for (const bone of this.carried[i]) pose.updateBone(bone);
  }
}

/** 从 from 往 to 转，一步不超过 MAX_TURN。 */
function approach(from: Quat, to: Quat): Quat {
  const angle = angleOf(quat.mul(to, quat.conjugate(from)));
  return angle <= MAX_TURN ? to : quat.slerp(from, to, MAX_TURN / angle);
}

/** 一根骨头和挂在它下面的全部，父在前。 */
function subtree({ parents }: Skeleton, top: number): number[] {
  const bones = [top];
  parents.forEach((parent, bone) => {
    if (bones.includes(parent)) bones.push(bone);
  });
  return bones;
}

function angleOf(turn: Quat): number {
  return 2 * Math.acos(Math.min(1, Math.abs(turn[3])));
}
