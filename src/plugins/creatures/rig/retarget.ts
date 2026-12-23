import { type Quat, quat, rotate, unrotate, type Vec3, vec3 } from '../math/vector.ts';
import type { MappedNode, ModelSkeleton } from './modelMap.ts';
import type { Pose } from './pose.ts';
import type { Skeleton } from './skeleton.ts';

/** 骨骼的局部变换，按节点下标连着存；引擎的 Pose 就是这个样子。 */
export interface NodePose {
  readonly translation: Float32Array;
  readonly rotation: Float32Array;
  readonly scale: Float32Array;
}

/** 把怪物骨架的姿态搬到一套模型的骨架上。每只怪、每个模型一份。 */
export class Retarget {
  private readonly parents: readonly number[];
  private readonly nodes: readonly MappedNode[];
  /** 静止时关节在怪物那根骨头里的位置。 */
  private readonly offsets: readonly (Vec3 | undefined)[];
  private readonly positions: Vec3[];
  private readonly rotations: Quat[];
  private readonly scales: Float64Array;

  constructor(model: ModelSkeleton, nodes: readonly MappedNode[], bones: Skeleton) {
    this.parents = model.nodes.map(({ parent }) => parent);
    this.nodes = nodes;
    this.offsets = nodes.map(({ link, source, position }) =>
      link === 'joint' || link === 'carried' ? vec3.sub(position, bones.bindPosition[source]) : undefined,
    );
    this.positions = nodes.map(() => [0, 0, 0]);
    this.rotations = nodes.map(() => quat.identity());
    this.scales = new Float64Array(nodes.length).fill(1);
  }

  /** 写进模型节点的局部变换。out 里先要是模型的静止姿势。 */
  write(pose: Pose, out: NodePose): void {
    this.nodes.forEach(({ source, rotation: turn }, i) => {
      const parent = this.parents[i];
      const position = parent < 0 ? pose.originPosition : this.positions[parent];
      const rotation = parent < 0 ? pose.originRotation : this.rotations[parent];
      const scale = parent < 0 ? 1 : this.scales[parent];
      if (source < 0) {
        const local = Array.from(out.rotation.subarray(i * 4, i * 4 + 4));
        quat.mul(rotation, local, this.rotations[i]);
        this.scales[i] = scale;
      } else {
        quat.mul(pose.worldRotation[source], turn, this.rotations[i]);
        out.rotation.set(quat.mul(quat.conjugate(rotation), this.rotations[i]), i * 4);
        this.scales[i] = pose.worldScale[source];
        out.scale.fill(this.scales[i] / scale, i * 3, i * 3 + 3);
      }
      const offset = this.offsets[i];
      if (offset) {
        const reach = rotate(offset, pose.worldRotation[source]);
        vec3.addScaled(pose.worldPosition[source], reach, this.scales[i], this.positions[i]);
        const local = unrotate(vec3.sub(this.positions[i], position), rotation);
        out.translation.set(vec3.scale(local, 1 / scale), i * 3);
      } else {
        const local = Array.from(out.translation.subarray(i * 3, i * 3 + 3));
        vec3.addScaled(position, rotate(local, rotation), scale, this.positions[i]);
      }
    });
  }
}
