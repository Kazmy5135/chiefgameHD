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

/** 网格、材质都相同的一组实例，可以一次画完。 */
export interface Batch {
  readonly primitive: RenderPrimitive;
  readonly instances: PlacedInstance[];
}

export interface PlacedInstance {
  readonly entity: Entity;
  /** 在 InstanceList.data 里排第几个。 */
  readonly index: number;
  readonly bounds: Sphere;
  readonly isMoving: boolean;
}

/** 从场景提取出的全部可画物。 */
export interface InstanceList {
  readonly batches: readonly Batch[];
  /** 全部实例的显卡数据。 */
  readonly data: Float32Array<ArrayBuffer>;
  /** 出现以来没动过的实体，按编号排。 */
  readonly still: readonly Entity[];
}

interface Instance {
  readonly current: Mat4;
  readonly previous: Mat4;
  readonly params: readonly number[];
  readonly seed: number;
  readonly flags: number;
}

export function extractInstances(world: World): InstanceList {
  const batches = new Map<unknown, Map<unknown, Batch>>();
  const instances: Instance[] = [];
  const still: Entity[] = [];

  // WorldMatrix 按建实体的顺序排；ModelInstance 的顺序取决于谁先加载完
  for (const [entity, matrix, model] of world.query(WorldMatrix, ModelInstance)) {
    const moving = isMoving(matrix, model);
    if (!moving) still.push(entity);
    // 刚出现的还没算过位置，这一帧的不能留着用
    const isSettled = !moving && matrix.motion === 'still' && model.motion === 'still';
    const params = world.get(entity, InstanceParams)?.values ?? NO_PARAMS;
    for (const primitive of activePrimitives(model)) {
      const { current, previous, bounds } = isSettled
        ? getOrCreate(stillPlaces, primitive, () => place(matrix, model, primitive))
        : place(matrix, model, primitive);
      const flags = (primitive.skinned ? FLAG_SKINNED : 0) | (moving ? FLAG_MOVING : 0);
      const index = instances.push({ current, previous, params, seed: model.seed, flags }) - 1;
      // 同一种材质的挨着画，少换管线和绑定；蒙皮网格各有自己的顶点缓冲，不能合批
      const geometry = primitive.skinned ?? primitive.mesh;
      const byGeometry = getOrCreate(batches, primitive.material, () => new Map<unknown, Batch>());
      const batch = getOrCreate(byGeometry, geometry, (): Batch => ({ primitive, instances: [] }));
      batch.instances.push({ entity, index, bounds, isMoving: moving });
    }
  }

  return {
    batches: [...batches.values()].flatMap((group) => [...group.values()]),
    data: pack(instances),
    still,
  };
}

/** 图元在世界里的位置。 */
interface Place {
  readonly current: Mat4;
  readonly previous: Mat4;
  readonly bounds: Sphere;
}

/** 建筑、道具这些没动过的，每个实例的每个图元只算一次。动过一次就再也不来这里查。 */
const stillPlaces = new WeakMap<RenderPrimitive, Place>();

function place(matrix: WorldMatrixData, model: ModelInstanceData, primitive: RenderPrimitive): Place {
  const current = nodeMatrix(matrix.current, model.globals, primitive);
  const previous = nodeMatrix(matrix.previous, model.previousGlobals, primitive);
  const scale = primitive.skinned ? SKINNED_BOUNDS_SCALE : 1;
  return { current, previous, bounds: transformSphere(primitive.mesh.bounds, current, scale) };
}

function pack(instances: readonly Instance[]): Float32Array<ArrayBuffer> {
  const data = new Float32Array(instances.length * INSTANCE_FLOATS);
  const flagWords = new Uint32Array(data.buffer);
  instances.forEach(({ current, previous, params, seed, flags }, i) => {
    const start = i * INSTANCE_FLOATS;
    data.set(current, start);
    data.set(previous, start + 16);
    data.set(params, start + 32);
    data[start + 36] = seed;
    flagWords[start + 37] = flags;
  });
  return data;
}

/** 蒙皮的一律算会动。 */
function isMoving(matrix: WorldMatrixData, model: ModelInstanceData): boolean {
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
