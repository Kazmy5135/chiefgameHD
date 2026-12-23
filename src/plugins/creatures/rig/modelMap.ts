import { type ModelAsset, triple } from '#engine';
import { z } from 'zod';
import { type Quat, quat, rotate, type Vec3, vec3 } from '../math/vector.ts';
import { wildcard } from './channels.ts';
import { Pose } from './pose.ts';
import type { Rig } from './rig.ts';
import { Skeleton } from './skeleton.ts';

/**
 * 骨架对照表：一套正式模型一份，说清它的每根骨头跟着怪物的哪根骨头走。
 * 动作、行为、参数都不改，换模型只换这张表。骨头同名、静止姿势也一样的模型不用写表。
 */
export const modelMapSchema = z.strictObject({
  note: z.string(),
  gltf: z.string(),
  /** 模型的静止姿势，相当于怪物的各通道是多少；没写的是 0。`*` 一次写几个。 */
  rest: z.record(z.string(), z.number()).default({}),
  /** 模型骨头 → 怪物骨头。同名的不用写；null 是不管它，跟着自己的父骨头走。 */
  bones: z.record(z.string(), z.string().nullable()).default({}),
  /** 只学转动和胀缩，位置跟着模型自己的父骨头。写模型骨头的名字，可用 `*`。 */
  turnOnly: z.array(z.string()).default([]),
  /** 照原样挂在怪物那根骨头上，转轴用怪物的。盖子的铰链在两边相反的那一侧时用。 */
  carried: z.array(z.string()).default([]),
  /** 整个模型再挪多少，米；原点没对齐时用。 */
  shift: triple.default([0, 0, 0]),
});

export type ModelMap = z.output<typeof modelMapSchema>;
export type ModelSkeleton = Pick<ModelAsset, 'name' | 'nodes'>;

/** joint：关节就在一处；turnOnly、carried 见对照表；none：没有对应的，跟着父骨头。 */
type Link = 'joint' | 'turnOnly' | 'carried' | 'none';

export interface MappedNode {
  readonly name: string;
  readonly link: Link;
  /** 怪物的哪根骨头，没有是 -1。 */
  readonly source: number;
  /** 怪物各通道为 0 时，这个节点该在哪、朝哪，模型空间。 */
  readonly position: Vec3;
  readonly rotation: Quat;
}

/**
 * 模型的每个节点对上怪物的哪根骨头，并把模型从它自己的静止姿势摆回怪物的静止姿势。
 * 顺着模型自己的父子关系一节节摆：腿在模型里挂在哪节筒身上，筒身合拢时就跟着哪节。
 */
export function mapModel(rig: Rig, model: ModelSkeleton, map?: ModelMap): MappedNode[] {
  const skeleton = new Skeleton(model);
  const rest = restPose(rig, map?.rest ?? {});
  const turns: Quat[] = [];
  const result: MappedNode[] = [];
  skeleton.names.forEach((name, i) => {
    const { link, source } = findLink(name, rig.skeleton, map);
    const parent = skeleton.parents[i];
    const parentTurn = turns[parent] ?? quat.identity();
    const turn = source < 0 ? parentTurn : quat.conjugate(rest.worldRotation[source]);
    const position =
      parent < 0
        ? vec3.add(skeleton.bindPosition[i], map?.shift ?? [0, 0, 0])
        : vec3.add(result[parent].position, rotate(skeleton.offset[i], parentTurn));
    if (link === 'joint') vec3.sub(position, rest.shift[source], position);
    turns.push(turn);
    result.push({ name, link, source, position, rotation: quat.mul(turn, skeleton.bindRotation[i]) });
  });
  return result;
}

function findLink(name: string, bones: Skeleton, map?: ModelMap): Pick<MappedNode, 'link' | 'source'> {
  const wanted = map?.bones[name];
  if (wanted === null || (wanted === undefined && !bones.has(name))) return { link: 'none', source: -1 };
  const isListed = (patterns: readonly string[] = []): boolean =>
    patterns.some((pattern) => wildcard(pattern)(name));
  const link = isListed(map?.turnOnly) ? 'turnOnly' : isListed(map?.carried) ? 'carried' : 'joint';
  return { link, source: bones.indexOf(wanted ?? name) };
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

/**
 * 照模型的关节位置调怪物骨架的长短：腿多长、胯在哪都听模型的，动作和 IK 在新长短上照算，脚才踩得准。
 * 模型没有的骨头离父骨头多远照旧。
 */
export function fitSkeleton(reference: ModelSkeleton, rig: Rig, nodes: readonly MappedNode[]): ModelSkeleton {
  const { bindPosition } = rig.skeleton;
  const joints = new Map<number, Vec3>();
  for (const { link, source, position } of nodes) {
    if (link === 'joint' && !joints.has(source)) joints.set(source, position);
  }
  const placed: Vec3[] = [];
  const fitted = reference.nodes.map((node, i) => {
    const { parent } = node;
    const from = placed[parent] ?? [0, 0, 0];
    const usual = vec3.sub(bindPosition[i], bindPosition[parent] ?? [0, 0, 0]);
    placed.push(joints.get(i) ?? vec3.add(from, usual));
    return { ...node, translation: vec3.sub(placed[i], from) };
  });
  return { name: reference.name, nodes: fitted };
}
