import type { ModelAsset } from '#engine';
import { wildcard } from './channels.ts';
import { type Quat, quat, rotate, type Vec3, vec3 } from '../math/vector.ts';

/**
 * 骨架。内部一律把每根骨头的静止朝向当作与模型轴对齐，
 * 这样配置里的转轴、代码里的角度都不受建模工具的骨骼朝向影响；
 * 写回 Animator 时再用 bindRotation 换算。
 */
export class Skeleton {
  readonly names: readonly string[];
  /** 父骨头下标，-1 是根。父总在子前面。 */
  readonly parents: readonly number[];
  /** 静止时的模型空间位置和朝向。 */
  readonly bindPosition: readonly Vec3[];
  readonly bindRotation: readonly Quat[];
  /** 相对父骨头的偏移，模型轴。 */
  readonly offset: readonly Vec3[];
  private readonly indices: ReadonlyMap<string, number>;

  constructor(model: Pick<ModelAsset, 'name' | 'nodes'>) {
    this.names = model.nodes.map(({ name }) => name);
    this.parents = model.nodes.map(({ parent }) => parent);
    this.indices = new Map(this.names.map((name, index) => [name, index]));
    if (this.indices.size !== this.names.length) throw new Error(`模型 ${model.name} 有重名的节点`);

    const positions: Vec3[] = [];
    const rotations: Quat[] = [];
    for (const { name, parent, translation, rotation, scale } of model.nodes) {
      if (Array.from(scale).some((value) => Math.abs(value - 1) > 1e-3)) {
        throw new Error(`模型 ${model.name} 的节点 ${name} 带缩放，导出前要烘焙`);
      }
      const local = Array.from(translation);
      const parentRotation = rotations[parent] ?? quat.identity();
      positions.push(vec3.add(positions[parent] ?? [0, 0, 0], rotate(local, parentRotation)));
      rotations.push(quat.normalize(quat.mul(parentRotation, Array.from(rotation))));
    }
    this.bindPosition = positions;
    this.bindRotation = rotations;
    this.offset = positions.map((position, i) =>
      this.parents[i] < 0 ? [...position] : vec3.sub(position, positions[this.parents[i]]),
    );
  }

  get size(): number {
    return this.names.length;
  }

  /** `*` 匹配任意一段，如 `arm_l1_*`。 */
  match(pattern: string): string[] {
    if (!pattern.includes('*')) return [this.names[this.indexOf(pattern)]];
    const found = this.names.filter(wildcard(pattern));
    if (found.length === 0) throw new Error(`模型里没有骨头匹配 ${pattern}`);
    return found;
  }

  has(name: string): boolean {
    return this.indices.has(name);
  }

  indexOf(name: string): number {
    const index = this.indices.get(name);
    if (index === undefined) throw new Error(`模型里没有骨头 ${name}，已有：${this.names.join('、')}`);
    return index;
  }
}
