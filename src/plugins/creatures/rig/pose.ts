import { lerp } from '../math/scalar.ts';
import { type Quat, quat, rotate, type Vec3, vec3 } from '../math/vector.ts';
import type { Skeleton } from './skeleton.ts';

/** 最大的怪，骨头离身子也到不了这么远，米。 */
const FARTHEST = 100;

/** 一帧的骨架姿态：局部的位移和旋转，以及由它们推出的世界位置和朝向。 */
export class Pose {
  readonly skeleton: Skeleton;
  /** 整个怪物在世界里的位置和朝向。 */
  readonly originPosition: Vec3 = [0, 0, 0];
  readonly originRotation: Quat = quat.identity();
  /** 在静止偏移之外再挪多少，父骨头的轴。 */
  readonly shift: Vec3[];
  readonly rotation: Quat[];
  /** 等比缩放，子骨头跟着一起。囊胀缩用。 */
  readonly scale: Float64Array;
  readonly worldPosition: Vec3[];
  readonly worldRotation: Quat[];
  readonly worldScale: Float64Array;

  constructor(skeleton: Skeleton) {
    this.skeleton = skeleton;
    this.shift = skeleton.names.map(() => [0, 0, 0]);
    this.rotation = skeleton.names.map(() => quat.identity());
    this.scale = new Float64Array(skeleton.size).fill(1);
    this.worldScale = new Float64Array(skeleton.size).fill(1);
    this.worldPosition = skeleton.names.map(() => [0, 0, 0]);
    this.worldRotation = skeleton.names.map(() => quat.identity());
    this.updateWorld();
  }

  /** 回到静止姿态，保留所在位置。 */
  resetLocal(): void {
    for (const shift of this.shift) shift.fill(0);
    for (const rotation of this.rotation) quat.identity(rotation);
    this.scale.fill(1);
  }

  updateWorld(): void {
    for (let i = 0; i < this.skeleton.size; i++) this.updateBone(i);
  }

  /** 只重算一根骨头，前提是它的父骨头已经是最新的。 */
  updateBone(bone: number): void {
    const parent = this.skeleton.parents[bone];
    const parentPosition = parent < 0 ? this.originPosition : this.worldPosition[parent];
    const parentRotation = parent < 0 ? this.originRotation : this.worldRotation[parent];
    const position = this.worldPosition[bone];
    const parentScale = parent < 0 ? 1 : this.worldScale[parent];
    const offset = this.skeleton.offset[bone];
    const shift = this.shift[bone];
    for (let axis = 0; axis < 3; axis++) position[axis] = (offset[axis] + shift[axis]) * parentScale;
    this.worldScale[bone] = parentScale * this.scale[bone];
    rotate(position, parentRotation, position);
    for (let axis = 0; axis < 3; axis++) position[axis] += parentPosition[axis];
    quat.mul(parentRotation, this.rotation[bone], this.worldRotation[bone]);
  }

  /** 每根骨头都在身子附近，朝向是正常的数。弹簧发散时先被扯出去老远，过一阵才变成无穷大，两样都要认出来。 */
  get isSound(): boolean {
    const { originPosition: origin } = this;
    const isNear = (point: Readonly<Vec3>): boolean =>
      point.every((value, axis) => Math.abs(value - origin[axis]) < FARTHEST);
    return (
      this.worldPosition.every(isNear) && this.worldRotation.every((turn) => turn.every(Number.isFinite))
    );
  }

  copyFrom(source: Pose): void {
    vec3.copy(source.originPosition, this.originPosition);
    quat.copy(source.originRotation, this.originRotation);
    this.scale.set(source.scale);
    this.worldScale.set(source.worldScale);
    for (let i = 0; i < this.skeleton.size; i++) {
      vec3.copy(source.shift[i], this.shift[i]);
      quat.copy(source.rotation[i], this.rotation[i]);
      vec3.copy(source.worldPosition[i], this.worldPosition[i]);
      quat.copy(source.worldRotation[i], this.worldRotation[i]);
    }
  }

  /** 两个固定步之间的画面姿态。只插局部量，世界量重新推，骨头长度不会变。 */
  interpolate(from: Pose, to: Pose, t: number): void {
    vec3.lerp(from.originPosition, to.originPosition, t, this.originPosition);
    quat.slerp(from.originRotation, to.originRotation, t, this.originRotation);
    for (let i = 0; i < this.skeleton.size; i++) {
      vec3.lerp(from.shift[i], to.shift[i], t, this.shift[i]);
      quat.slerp(from.rotation[i], to.rotation[i], t, this.rotation[i]);
      this.scale[i] = lerp(from.scale[i], to.scale[i], t);
    }
    this.updateWorld();
  }
}

/** 换算成模型节点自己的局部变换，写给 Animator。 */
export function nodeTransform(
  pose: Pose,
  bone: number,
): { translation: Vec3; rotation: Quat; scale: number } {
  const { skeleton } = pose;
  const parent = skeleton.parents[bone];
  const parentBind = parent < 0 ? quat.identity() : skeleton.bindRotation[parent];
  const toParent = quat.conjugate(parentBind);
  return {
    translation: rotate(vec3.add(skeleton.offset[bone], pose.shift[bone]), toParent),
    rotation: quat.mul(quat.mul(toParent, pose.rotation[bone]), skeleton.bindRotation[bone]),
    scale: pose.scale[bone],
  };
}
