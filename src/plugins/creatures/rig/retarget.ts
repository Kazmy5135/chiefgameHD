import { type ModelAsset, triple } from '#engine';
import { z } from 'zod';
import { type Quat, quat, rotate, type Vec3, unrotate, vec3 } from '../math/vector.ts';
import { wildcard } from './channels.ts';
import { Pose } from './pose.ts';
import type { Rig } from './rig.ts';
import { Skeleton } from './skeleton.ts';

/**
 * 骨架对照表：一套正式模型一份，说清它的每根骨头跟着怪物的哪根骨头走。
 * 动作、行为、参数都不改，换模型只换这张表。
 */
export const retargetSchema = z.strictObject({
  note: z.string(),
  gltf: z.string(),
  /** 模型的静止姿势，相当于怪物的各通道是多少；没写的是 0。`*` 一次写几个。 */
  rest: z.record(z.string(), z.number()).default({}),
  /** 模型骨头 → 怪物骨头。同名的不用写；null 是不管它，跟着自己的父骨头走。 */
  bones: z.record(z.string(), z.string().nullable()).default({}),
  /** 只学转动、位置照模型自己的骨头长度的，如手指。写模型骨头的名字，可用 `*`。 */
  turnOnly: z.array(z.string()).default([]),
  /** 整个模型再挪多少，米；原点没对齐时用。 */
  shift: triple.default([0, 0, 0]),
});

export type RetargetTable = z.output<typeof retargetSchema>;

/** 骨骼的局部变换，按节点下标连着存；引擎的 Pose 就是这个样子。 */
export interface NodePose {
  readonly translation: Float32Array;
  readonly rotation: Float32Array;
  readonly scale: Float32Array;
}

interface Follower {
  /** 跟着怪物的哪根骨头，-1 是跟着自己的父骨头。 */
  readonly source: number;
  /** 静止时关节在怪物那根骨头里的位置。 */
  readonly offset: Vec3;
  /** 静止时节点相对怪物那根骨头的朝向。 */
  readonly turn: Quat;
  readonly turnOnly: boolean;
}

/** 把怪物骨架的姿态搬到一套模型的骨架上。每只怪、每个模型一份。 */
export class Retarget {
  /** 没有对应骨头、只跟着父骨头走的模型节点，查漏用。 */
  readonly unmatched: readonly string[];
  private readonly model: Pick<ModelAsset, 'name' | 'nodes'>;
  private readonly followers: readonly Follower[];
  private readonly positions: Vec3[];
  private readonly rotations: Quat[];
  private readonly scales: Float64Array;

  constructor(model: Pick<ModelAsset, 'name' | 'nodes'>, rig: Rig, table?: RetargetTable) {
    this.model = model;
    const rest = restPose(rig, table?.rest ?? {});
    const skeleton = new Skeleton(model);
    const names = new Set(rig.skeleton.names);
    const fixed = (table?.turnOnly ?? []).map(wildcard);
    this.followers = skeleton.names.map((name, i) => {
      const wanted = table?.bones[name];
      const found = wanted ?? (wanted === undefined && names.has(name) ? name : undefined);
      if (found === undefined) return { source: -1, offset: [], turn: [], turnOnly: false };
      const source = rig.skeleton.indexOf(found);
      const still = rest.worldRotation[source];
      const joint = vec3.add(skeleton.bindPosition[i], table?.shift ?? [0, 0, 0]);
      return {
        source,
        offset: unrotate(vec3.sub(joint, rest.worldPosition[source]), still),
        turn: quat.mul(quat.conjugate(still), skeleton.bindRotation[i]),
        turnOnly: fixed.some((matches) => matches(name)),
      };
    });
    this.unmatched = skeleton.names.filter((_, i) => this.followers[i].source < 0);
    this.positions = skeleton.names.map(() => [0, 0, 0]);
    this.rotations = skeleton.names.map(() => quat.identity());
    this.scales = new Float64Array(skeleton.size).fill(1);
  }

  /** 写进模型节点的局部变换。out 里先要是模型的静止姿势。 */
  write(pose: Pose, out: NodePose): void {
    this.model.nodes.forEach(({ parent }, i) => {
      const { source, offset, turn, turnOnly } = this.followers[i];
      const position = parent < 0 ? pose.originPosition : this.positions[parent];
      const rotation = parent < 0 ? pose.originRotation : this.rotations[parent];
      const scale = parent < 0 ? 1 : this.scales[parent];
      if (source >= 0) {
        const facing = pose.worldRotation[source];
        const size = pose.worldScale[source];
        quat.mul(facing, turn, this.rotations[i]);
        out.rotation.set(quat.mul(quat.conjugate(rotation), this.rotations[i]), i * 4);
        out.scale.fill(size / scale, i * 3, i * 3 + 3);
        this.scales[i] = size;
        if (!turnOnly) {
          const joint = vec3.addScaled(pose.worldPosition[source], rotate(offset, facing), size);
          vec3.copy(joint, this.positions[i]);
          const local = unrotate(vec3.sub(joint, position), rotation);
          out.translation.set(vec3.scale(local, 1 / scale), i * 3);
          return;
        }
      } else {
        const local = Array.from(out.rotation.subarray(i * 4, i * 4 + 4));
        quat.mul(rotation, local, this.rotations[i]);
        this.scales[i] = scale;
      }
      const local = Array.from(out.translation.subarray(i * 3, i * 3 + 3));
      vec3.addScaled(position, rotate(local, rotation), scale, this.positions[i]);
    });
  }
}

/** 怪物摆成模型静止时的样子。 */
function restPose(rig: Rig, channels: Readonly<Record<string, number>>): Pose {
  const values = new Float64Array(rig.channels.size);
  for (const [pattern, value] of Object.entries(channels)) {
    for (const channel of rig.channels.match(pattern)) values[channel] = value;
  }
  const pose = new Pose(rig.skeleton);
  rig.apply(values, new Float64Array(rig.channels.size), pose);
  pose.updateWorld();
  return pose;
}
