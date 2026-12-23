import { mat4, vec3, type Mat4 } from 'wgpu-matrix';
import type { Entity, World } from '../ecs/world.ts';
import {
  InstanceParams,
  ModelInstance,
  WorldMatrix,
  type ModelInstanceData,
  type WorldMatrixData,
} from '../scene/components.ts';
import { activePrimitives } from './lod.ts';
import type { RenderPrimitive } from './renderPrimitive.ts';
import type { Sphere } from './view.ts';

/** 与 mesh_vertex.wgsl 的 Instance 对应：两个矩阵、四个材质参数、随机数、标记，按 16 字节对齐。 */
const INSTANCE_FLOATS = 40;
const FLAG_SKINNED = 1;
const FLAG_MOVING = 2;
const NO_PARAMS = [0, 0, 0, 0] as const;
/** 蒙皮后会动出静止时的包围球，放大这么多倍。 */
const SKINNED_BOUNDS_SCALE = 1.6;

/** 网格、材质都相同的一组实例，可以一次画完。实例在 InstanceList 里挨着放，从 first 起共 count 个。 */
export interface Batch {
  readonly primitive: RenderPrimitive;
  readonly first: number;
  readonly count: number;
}

/** 从场景提取出的全部可画物。一帧要按几十个视角各查一遍，所以按实例的次序平铺在数组里。 */
export interface InstanceList {
  readonly batches: readonly Batch[];
  /** 全部实例的显卡数据。 */
  readonly data: Float32Array<ArrayBuffer>;
  /** 每个实例的包围球，四个数。 */
  readonly bounds: Float32Array;
  readonly entities: readonly Entity[];
  /** 每个实例会不会动。 */
  readonly moving: readonly boolean[];
  /** 出现以来没动过的实体，按编号排。 */
  readonly still: readonly Entity[];
}

interface Instance {
  readonly entity: Entity;
  readonly place: Place;
  readonly isMoving: boolean;
  readonly params: readonly number[];
  readonly seed: number;
}

interface Group {
  readonly primitive: RenderPrimitive;
  readonly instances: Instance[];
}

export function extractInstances(world: World): InstanceList {
  const groups = new Map<unknown, Map<unknown, Group>>();
  const still: Entity[] = [];

  // WorldMatrix 按建实体的顺序排；ModelInstance 的顺序取决于谁先加载完
  for (const [entity, matrix, model] of world.query(WorldMatrix, ModelInstance)) {
    const isMoving = canMove(matrix, model);
    if (!isMoving) still.push(entity);
    // 刚出现的还没算过位置，这一帧的不能留着用
    const isSettled = !isMoving && matrix.motion === 'still' && model.motion === 'still';
    const params = world.get(entity, InstanceParams)?.values ?? NO_PARAMS;
    for (const primitive of activePrimitives(model)) {
      const instancePlace = isSettled
        ? getOrCreate(stillPlaces, primitive, () => place(matrix, model, primitive))
        : place(matrix, model, primitive);
      // 同一种材质的挨着画，少换管线和绑定；蒙皮网格各有自己的顶点缓冲，不能合批
      const geometry = primitive.skinned ?? primitive.mesh;
      const byGeometry = getOrCreate(groups, primitive.material, () => new Map<unknown, Group>());
      const group = getOrCreate(byGeometry, geometry, (): Group => ({ primitive, instances: [] }));
      group.instances.push({ entity, place: instancePlace, isMoving, params, seed: model.seed });
    }
  }
  return { ...layOut([...groups.values()].flatMap((group) => [...group.values()])), still };
}

/** 一组挨着一组排进平铺的数组。 */
function layOut(groups: readonly Group[]): Omit<InstanceList, 'still'> {
  const batches: Batch[] = [];
  const instances: Instance[] = [];
  for (const group of groups) {
    batches.push({ primitive: group.primitive, first: instances.length, count: group.instances.length });
    instances.push(...group.instances);
  }
  const bounds = new Float32Array(instances.length * 4);
  instances.forEach(({ place }, i) => bounds.set(place.bounds, i * 4));
  const isSkinned = batches.flatMap(({ primitive, count }) =>
    new Array<boolean>(count).fill(primitive.skinned !== undefined),
  );
  return {
    batches,
    bounds,
    data: pack(instances, isSkinned),
    entities: instances.map(({ entity }) => entity),
    moving: instances.map(({ isMoving }) => isMoving),
  };
}

/** 图元在世界里的位置。 */
interface Place {
  readonly current: Mat4;
  readonly previous: Mat4;
  readonly bounds: Float32Array;
}

/** 建筑、道具这些没动过的，每个实例的每个图元只算一次。动过一次就再也不来这里查。 */
const stillPlaces = new WeakMap<RenderPrimitive, Place>();

function place(matrix: WorldMatrixData, model: ModelInstanceData, primitive: RenderPrimitive): Place {
  const current = nodeMatrix(matrix.current, model.globals, primitive);
  const previous = nodeMatrix(matrix.previous, model.previousGlobals, primitive);
  const scale = primitive.skinned ? SKINNED_BOUNDS_SCALE : 1;
  return { current, previous, bounds: transformSphere(primitive.mesh.bounds, current, scale) };
}

function pack(instances: readonly Instance[], isSkinned: readonly boolean[]): Float32Array<ArrayBuffer> {
  const data = new Float32Array(instances.length * INSTANCE_FLOATS);
  const flagWords = new Uint32Array(data.buffer);
  instances.forEach(({ place, params, seed, isMoving }, i) => {
    const start = i * INSTANCE_FLOATS;
    data.set(place.current, start);
    data.set(place.previous, start + 16);
    data.set(params, start + 32);
    data[start + 36] = seed;
    flagWords[start + 37] = (isSkinned[i] ? FLAG_SKINNED : 0) | (isMoving ? FLAG_MOVING : 0);
  });
  return data;
}

/** 蒙皮的一律算会动。 */
function canMove(matrix: WorldMatrixData, model: ModelInstanceData): boolean {
  if (matrix.motion === 'moved' || model.motion === 'moved') return true;
  return model.palettes.length > 0;
}

/** 蒙皮结果已经在模型空间，不再乘节点矩阵。 */
function nodeMatrix(world: Mat4, globals: Float32Array, primitive: RenderPrimitive): Mat4 {
  if (primitive.skinned) return world;
  return mat4.multiply(world, globals.subarray(primitive.node * 16, primitive.node * 16 + 16));
}

function transformSphere(bounds: Sphere, matrix: Mat4, scale: number): Float32Array {
  const center = vec3.transformMat4([bounds[0], bounds[1], bounds[2]], matrix);
  const stretch = Math.max(...mat4.getScaling(matrix));
  return new Float32Array([...center, bounds[3] * stretch * scale]);
}

function getOrCreate<K extends object, V>(map: Map<K, V> | WeakMap<K, V>, key: K, create: () => V): V {
  let value = map.get(key);
  if (value === undefined) {
    value = create();
    map.set(key, value);
  }
  return value;
}
