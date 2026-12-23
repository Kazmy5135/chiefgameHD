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
  /** 每帧反复用的中间量，不用每根骨头新建。 */
  private readonly local: Quat = quat.identity();
  private readonly point: Vec3 = [0, 0, 0];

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
    for (let node = 0; node < this.nodes.length; node++) {
      const parent = this.parents[node];
      const position = parent < 0 ? pose.originPosition : this.positions[parent];
      const rotation = parent < 0 ? pose.originRotation : this.rotations[parent];
      const scale = parent < 0 ? 1 : this.scales[parent];
      this.turn(node, pose, rotation, scale, out);
      this.move(node, pose, { position, rotation, scale }, out);
    }
  }

  private turn(node: number, pose: Pose, parent: Readonly<Quat>, scale: number, out: NodePose): void {
    const { source, rotation } = this.nodes[node];
    const world = this.rotations[node];
    if (source < 0) {
      quat.mul(parent as Quat, read(out.rotation, node, this.local), world);
      this.scales[node] = scale;
      return;
    }
    quat.mul(pose.worldRotation[source], rotation, world);
    quat.mul(quat.conjugate(parent as Quat, this.local), world, this.local);
    out.rotation.set(this.local, node * 4);
    this.scales[node] = pose.worldScale[source];
    out.scale.fill(this.scales[node] / scale, node * 3, node * 3 + 3);
  }

  private move(node: number, pose: Pose, parent: Placement, out: NodePose): void {
    const offset = this.offsets[node];
    const world = this.positions[node];
    const { point } = this;
    if (offset) {
      const { source } = this.nodes[node];
      rotate(offset, pose.worldRotation[source], point);
      vec3.addScaled(pose.worldPosition[source], point, this.scales[node], world);
      unrotate(vec3.sub(world, parent.position as Vec3, point), parent.rotation, point);
      out.translation.set(vec3.scale(point, 1 / parent.scale, point), node * 3);
    } else {
      rotate(read(out.translation, node, point), parent.rotation, point);
      vec3.addScaled(parent.position as Vec3, point, parent.scale, world);
    }
  }
}

/** 父节点在世界里的样子。 */
interface Placement {
  readonly position: Readonly<Vec3>;
  readonly rotation: Readonly<Quat>;
  readonly scale: number;
}

/** 从连着存的数组里取第 node 个，写进 into。 */
function read(packed: Float32Array, node: number, into: number[]): number[] {
  for (let i = 0; i < into.length; i++) into[i] = packed[node * into.length + i];
  return into;
}
