import type { Mat4 } from 'wgpu-matrix';
import { multiplyAffine } from '../core/flatMatrix.ts';
import type { Entity, World } from '../ecs/world.ts';
import {
  InstanceParams,
  ModelInstance,
  WorldMatrix,
  YieldsView,
  type ModelInstanceData,
  type WorldMatrixData,
} from '../scene/components.ts';
import { activePrimitives } from './lod.ts';
import type { RenderPrimitive } from './renderPrimitive.ts';

/** 与 mesh_vertex.wgsl 的 Instance 对应：两个矩阵、四个材质参数、随机数、标记，按 16 字节对齐。 */
const INSTANCE_FLOATS = 40;
const PREVIOUS = 16;
const PARAMS = 32;
const SEED = 36;
const FLAGS = 37;
const FLAG_SKINNED = 1;
const FLAG_MOVING = 2;
const FLAG_YIELDING = { hunter: 4, lens: 8 } as const;
const NO_PARAMS = [0, 0, 0, 0] as const;
/** 蒙皮后会动出静止时的包围球，放大这么多倍。 */
const SKINNED_BOUNDS_SCALE = 1.6;

/** 网格、材质都相同的一组实例，可以一次画完。实例在 InstanceList 里挨着放，从 first 起共 count 个。 */
export interface Batch {
  readonly primitive: RenderPrimitive;
  readonly first: number;
  readonly count: number;
}

/** 从场景提取出的全部可画物。一帧要按几十个视角各查一遍，所以按实例的次序平铺在数组里。只在这一帧有效。 */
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

/** 场景里的一个图元。 */
interface Drawn {
  readonly entity: Entity;
  readonly primitive: RenderPrimitive;
}

/** 排好的次序。画的还是同样这些东西时一直留用。 */
interface Arrangement {
  /** 按场景里遍历到的次序。 */
  readonly drawn: readonly Drawn[];
  /** drawn 的第几个排在 InstanceList 的第几个。 */
  readonly slots: readonly number[];
  readonly batches: readonly Batch[];
  readonly entities: readonly Entity[];
  readonly data: Float32Array<ArrayBuffer>;
  /** 和 data 同一段内存。 */
  readonly words: Uint32Array;
  readonly bounds: Float32Array;
  readonly moving: boolean[];
  /** 建筑、道具这些没动过的，位置只写一次。 */
  readonly placed: boolean[];
}

/** 每帧列出全部可画物。大多数帧里画的还是那些东西，只改会动的那几个的位置。 */
export class InstanceExtractor {
  private arrangement = arrange([]);

  extract(world: World): InstanceList {
    const still = this.fill(world) ?? this.rearrange(world);
    const { batches, data, bounds, entities, moving } = this.arrangement;
    return { batches, data, bounds, entities, moving, still };
  }

  private rearrange(world: World): Entity[] {
    this.arrangement = arrange(listDrawn(world));
    return this.fill(world)!;
  }

  /** 照排好的次序写进去，返回没动过的实体；场景里的东西和排的对不上就返回空。 */
  private fill(world: World): Entity[] | undefined {
    const { arrangement } = this;
    const { drawn, slots } = arrangement;
    const still: Entity[] = [];
    let next = 0;
    for (const [entity, matrix, model] of world.query(WorldMatrix, ModelInstance)) {
      const isMoving = canMove(matrix, model);
      if (!isMoving) still.push(entity);
      const params = world.get(entity, InstanceParams)?.values ?? NO_PARAMS;
      const yieldsTo = world.get(entity, YieldsView)?.to;
      for (const { levels, current } of model.lodGroups) {
        for (const primitive of levels[current].primitives) {
          const known = drawn[next];
          if (known?.entity !== entity || known.primitive !== primitive) return undefined;
          write(arrangement, slots[next++], { matrix, model, primitive, params, isMoving, yieldsTo });
        }
      }
    }
    return next === drawn.length ? still : undefined;
  }
}

/** WorldMatrix 按建实体的顺序排；ModelInstance 的顺序取决于谁先加载完。 */
function listDrawn(world: World): Drawn[] {
  return [...world.query(WorldMatrix, ModelInstance)].flatMap(([entity, , model]) =>
    activePrimitives(model).map((primitive) => ({ entity, primitive })),
  );
}

function arrange(drawn: readonly Drawn[]): Arrangement {
  // 同一种材质的挨着画，少换管线和绑定；蒙皮网格各有自己的顶点缓冲，不能合批
  const groups = new Map<unknown, Map<unknown, number[]>>();
  drawn.forEach(({ primitive: { material, skinned, mesh } }, i) => {
    const byGeometry = getOrCreate(groups, material, () => new Map<unknown, number[]>());
    getOrCreate(byGeometry, skinned ?? mesh, () => []).push(i);
  });

  const batches: Batch[] = [];
  const order: number[] = [];
  for (const members of [...groups.values()].flatMap((group) => [...group.values()])) {
    batches.push({ primitive: drawn[members[0]].primitive, first: order.length, count: members.length });
    order.push(...members);
  }
  const slots = new Array<number>(drawn.length);
  order.forEach((member, slot) => (slots[member] = slot));
  const data = new Float32Array(drawn.length * INSTANCE_FLOATS);
  return {
    drawn,
    slots,
    batches,
    entities: order.map((member) => drawn[member].entity),
    data,
    words: new Uint32Array(data.buffer),
    bounds: new Float32Array(drawn.length * 4),
    moving: new Array<boolean>(drawn.length).fill(false),
    placed: new Array<boolean>(drawn.length).fill(false),
  };
}

interface Instance {
  readonly matrix: WorldMatrixData;
  readonly model: ModelInstanceData;
  readonly primitive: RenderPrimitive;
  readonly params: ArrayLike<number>;
  readonly isMoving: boolean;
  readonly yieldsTo: keyof typeof FLAG_YIELDING | undefined;
}

function write(target: Arrangement, slot: number, instance: Instance): void {
  const { data, words, bounds, moving, placed } = target;
  const { matrix, model, primitive, params, isMoving, yieldsTo } = instance;
  const start = slot * INSTANCE_FLOATS;
  if (isMoving || !placed[slot]) {
    writeMatrix(data, start, matrix.current, model.globals, primitive);
    writeMatrix(data, start + PREVIOUS, matrix.previous, model.previousGlobals, primitive);
    writeBounds(bounds, slot * 4, data, start, primitive);
    // 刚出现的还没算过位置，这一帧的不能留着用
    placed[slot] = !isMoving && matrix.motion === 'still' && model.motion === 'still';
  }
  data.set(params, start + PARAMS);
  data[start + SEED] = model.seed;
  words[start + FLAGS] =
    (primitive.skinned ? FLAG_SKINNED : 0) |
    (isMoving ? FLAG_MOVING : 0) |
    (yieldsTo ? FLAG_YIELDING[yieldsTo] : 0);
  moving[slot] = isMoving;
}

/** 蒙皮的一律算会动。 */
function canMove(matrix: WorldMatrixData, model: ModelInstanceData): boolean {
  if (matrix.motion === 'moved' || model.motion === 'moved') return true;
  return model.palettes.length > 0;
}

/** 蒙皮结果已经在模型空间，不再乘节点矩阵。 */
function writeMatrix(
  data: Float32Array,
  start: number,
  world: Mat4,
  globals: Float32Array,
  { skinned, node }: RenderPrimitive,
): void {
  if (skinned) data.set(world, start);
  else multiplyAffine(world as Float32Array, 0, globals, node * 16, data, start);
}

/** 网格的包围球搬到世界里。matrix 是 data 从 start 起的 16 个数。 */
function writeBounds(
  bounds: Float32Array,
  at: number,
  data: Float32Array,
  start: number,
  { mesh, skinned }: RenderPrimitive,
): void {
  const [x, y, z, radius] = mesh.bounds;
  let stretch = 0;
  for (let axis = 0; axis < 3; axis++) {
    const [a, b, c] = [data[start + axis], data[start + 4 + axis], data[start + 8 + axis]];
    bounds[at + axis] = a * x + b * y + c * z + data[start + 12 + axis];
    const column = start + axis * 4;
    stretch = Math.max(stretch, Math.hypot(data[column], data[column + 1], data[column + 2]));
  }
  bounds[at + 3] = radius * stretch * (skinned ? SKINNED_BOUNDS_SCALE : 1);
}

function getOrCreate<K, V>(map: Map<K, V>, key: K, create: () => V): V {
  let value = map.get(key);
  if (value === undefined) {
    value = create();
    map.set(key, value);
  }
  return value;
}
