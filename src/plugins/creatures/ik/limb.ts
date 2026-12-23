import { clamp, DEGREES, wrapAngle } from '../math/scalar.ts';
import { quat, type Vec3, unrotate, vec3 } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';
import type { LegConfig, LegType } from '../rig/rigSchema.ts';
import type { Skeleton } from '../rig/skeleton.ts';
import { HingeChain } from './hingeChain.ts';

/**
 * 一条腿的 IK：根部绕轴摆，决定腿所在的平面；平面里是一串铰链。
 * 真实模型的关节多少会偏离这个平面，偏移量在转动中不变，解的时候一并算进去，脚尖仍能精确落点。
 */
export class Limb {
  readonly swivelBone: number;
  readonly footBone: number;
  /** 静止时脚的位置，模型空间。 */
  readonly restFoot: Vec3;
  private readonly hingeBones: readonly number[];
  private readonly parentBone: number;
  private readonly axis: Vec3;
  /** 静止时腿伸出去的方向（垂直于 axis）和平面法线。 */
  private readonly outward: Vec3;
  private readonly normal: Vec3;
  private readonly swivelRange: readonly [number, number];
  private readonly chain: HingeChain;
  private readonly bindAngles: readonly number[];
  private readonly baseU: number;
  private readonly baseV: number;
  /** 脚尖偏离平面的距离。 */
  private readonly footSkew: number;
  private readonly side: number;
  private swivel = 0;

  constructor(skeleton: Skeleton, leg: LegConfig, type: LegType) {
    this.swivelBone = skeleton.indexOf(leg.swivel);
    this.hingeBones = leg.hinges.map((name) => skeleton.indexOf(name));
    this.footBone = skeleton.indexOf(leg.foot);
    this.parentBone = skeleton.parents[this.swivelBone];
    this.restFoot = skeleton.bindPosition[this.footBone];
    if (type.hinges.length !== this.hingeBones.length) {
      throw new Error(
        `腿 ${leg.foot} 有 ${this.hingeBones.length} 个铰链，类型里写了 ${type.hinges.length} 个范围`,
      );
    }

    const pivot = skeleton.bindPosition[this.swivelBone];
    this.axis = vec3.normalize(type.axis);
    const reach = vec3.sub(this.restFoot, pivot);
    this.outward = vec3.normalize(vec3.addScaled(reach, this.axis, -vec3.dot(reach, this.axis)));
    this.normal = vec3.cross(this.outward, this.axis);
    // 摆动范围两侧同义：正值往前（虫）或往里收（兽）。
    this.side = this.outward[0] >= 0 ? -1 : 1;
    this.swivelRange = type.swivel;

    const points = [...this.hingeBones, this.footBone].map((bone) => {
      const offset = vec3.sub(skeleton.bindPosition[bone], pivot);
      return [vec3.dot(offset, this.outward), vec3.dot(offset, this.axis)] as const;
    });
    [this.baseU, this.baseV] = points[0];
    this.footSkew = vec3.dot(reach, this.normal);
    const hinges = type.hinges.map(([min, max], i) => {
      const u = points[i + 1][0] - points[i][0];
      const v = points[i + 1][1] - points[i][1];
      return {
        bindAngle: Math.atan2(v, u),
        length: Math.hypot(u, v),
        min: min * DEGREES,
        max: max * DEGREES,
      };
    });
    this.bindAngles = hinges.map(({ bindAngle }) => bindAngle);
    this.chain = new HingeChain(hinges, type.tipAngle * DEGREES);
  }

  /** 当前各关节的角度，度：先是根部摆动，再是各铰链的弯曲。 */
  get jointAngles(): number[] {
    return [this.swivel * this.side, ...this.chain.flex].map((angle) => angle / DEGREES);
  }

  beginStep(): void {
    this.chain.beginStep();
  }

  /**
   * 让脚尖够到世界坐标 target，改写 pose 里这条腿的旋转。
   * 前提是父骨头的世界变换已经是最新的。返回差多少米。
   */
  solve(pose: Pose, target: Readonly<Vec3>): number {
    pose.updateBone(this.swivelBone);
    const offset = vec3.sub(target as Vec3, pose.worldPosition[this.swivelBone]);
    const local = unrotate(offset, pose.worldRotation[this.parentBone]);
    const v = vec3.dot(local, this.axis);
    const along = vec3.dot(local, this.outward);
    const across = vec3.dot(local, this.normal);
    const reach = Math.sqrt(Math.max(0, along * along + across * across - this.footSkew * this.footSkew));
    this.updateSwivel(along, across, reach);
    const error = this.chain.solve(reach - this.baseU, v - this.baseV);
    this.write(pose);
    for (const bone of [this.swivelBone, ...this.hingeBones, this.footBone]) pose.updateBone(bone);
    return Math.max(error, vec3.distance(pose.worldPosition[this.footBone], target as Vec3));
  }

  private updateSwivel(along: number, across: number, reach: number): void {
    // 目标几乎在转轴上时方向没有意义，保持原样，免得腿打转。
    if (Math.hypot(along, across) < 0.02) return;
    // 绕 axis 正转时 outward 转向 -normal。
    const angle = wrapAngle(Math.atan2(-across, along) + Math.atan2(this.footSkew, reach));
    const [min, max] = this.swivelRange;
    this.swivel = clamp(angle * this.side, min * DEGREES, max * DEGREES) * this.side;
  }

  private write(pose: Pose): void {
    quat.fromAxisAngle(this.axis, this.swivel, pose.rotation[this.swivelBone]);
    let previous = 0;
    this.hingeBones.forEach((bone, i) => {
      const turned = this.chain.angles[i] - this.bindAngles[i];
      const turn = quat.fromAxisAngle(this.normal, turned - previous);
      previous = turned;
      // 人和兽的髋：摆动和第一个铰链是同一根骨头，先摆后弯。
      if (bone === this.swivelBone) quat.mul(pose.rotation[bone], turn, pose.rotation[bone]);
      else quat.copy(turn, pose.rotation[bone]);
    });
  }
}
