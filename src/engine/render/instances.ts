import { mat4, vec3, type Mat4 } from 'wgpu-matrix';
import type { World } from '../ecs/world.ts';
import { ModelInstance, WorldMatrix } from '../scene/components.ts';
import type { RenderPrimitive } from './renderPrimitive.ts';
import type { Sphere } from './view.ts';

/** 与 mesh_vertex.wgsl 的 Instance 对应：两个矩阵加一个随机数，按 16 字节对齐。 */
export const INSTANCE_FLOATS = 36;
/** 蒙皮后会动出静止时的包围球，放大这么多倍。 */
const SKINNED_BOUNDS_SCALE = 1.6;

/** 网格、材质都相同的一组实例，可以一次画完。 */
export interface Batch {
  readonly primitive: RenderPrimitive;
  readonly instances: { readonly index: number; readonly bounds: Sphere }[];
}

/** 从场景提取出的全部可画物。 */
export interface InstanceList {
  readonly batches: readonly Batch[];
  /** 全部实例的显卡数据。 */
  readonly data: Float32Array<ArrayBuffer>;
}

export function extractInstances(world: World): InstanceList {
  const batches = new Map<unknown, Map<unknown, Batch>>();
  const matrices: Mat4[] = [];
  const seeds: number[] = [];

  // WorldMatrix 按建实体的顺序排；ModelInstance 的顺序取决于谁先加载完
  for (const [, matrix, instance] of world.query(WorldMatrix, ModelInstance)) {
    for (const primitive of instance.primitives) {
      const index = seeds.push(instance.seed) - 1;
      const current = nodeMatrix(matrix.current, instance.globals, primitive);
      matrices.push(current, nodeMatrix(matrix.previous, instance.previousGlobals, primitive));
      // 蒙皮网格各有自己的顶点缓冲，不能合批
      const geometry = primitive.skinned ?? primitive.mesh;
      const byMaterial = getOrCreate(batches, geometry, () => new Map<unknown, Batch>());
      const batch = getOrCreate(byMaterial, primitive.material, (): Batch => ({ primitive, instances: [] }));
      const scale = primitive.skinned ? SKINNED_BOUNDS_SCALE : 1;
      batch.instances.push({ index, bounds: transformSphere(primitive.mesh.bounds, current, scale) });
    }
  }

  const data = new Float32Array(seeds.length * INSTANCE_FLOATS);
  seeds.forEach((seed, i) => {
    data.set(matrices[i * 2], i * INSTANCE_FLOATS);
    data.set(matrices[i * 2 + 1], i * INSTANCE_FLOATS + 16);
    data[i * INSTANCE_FLOATS + 32] = seed;
  });
  return { batches: [...batches.values()].flatMap((group) => [...group.values()]), data };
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

function getOrCreate<K, V>(map: Map<K, V>, key: K, create: () => V): V {
  let value = map.get(key);
  if (value === undefined) {
    value = create();
    map.set(key, value);
  }
  return value;
}
