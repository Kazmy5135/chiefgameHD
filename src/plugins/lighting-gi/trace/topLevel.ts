import { buildBvh } from './bvhBuilder.ts';
import {
  INSTANCE_WORDS,
  LEFT_CHILD,
  NODE_WORDS,
  RIGHT_CHILD,
  TOP_LEVEL_DEPTH,
  UNREACHABLE,
  leafReference,
  relocateNodes,
} from './format.ts';
import type { WordStore } from './wordStore.ts';

/** 场景里一块刚体：显存格式的实例记录，和它在世界空间的包围盒。 */
export interface PlacedInstance {
  readonly record: Uint32Array;
  readonly bounds: Float32Array;
}

/** 静止和会动的实例各自的上限。 */
const GROUP_CAPACITY = 4096;
const GROUPS = 2;
/** 顶层树在节点缓冲最前面占的节点数：一个根，加每组一片。 */
export const TOP_LEVEL_NODES = 1 + GROUPS * GROUP_CAPACITY;

type Group = 'still' | 'moving';

/**
 * 顶层树。静止的实例一棵，会动的另一棵，挂在同一个根下：
 * 怪物每帧在动，只用重建它们那一小棵，几千件静止的场景不用陪着重排。
 */
export class TopLevel {
  private readonly nodes: WordStore;
  private readonly instances: WordStore;
  private readonly root = new Uint32Array(NODE_WORDS);

  constructor(nodes: WordStore, instances: WordStore) {
    this.nodes = nodes;
    this.instances = instances;
    if (nodes.length !== 0) throw new Error('顶层树要放在节点缓冲的最前面');
    nodes.write(0, new Uint32Array(TOP_LEVEL_NODES * NODE_WORDS));
    this.rebuild('still', []);
    this.rebuild('moving', []);
  }

  rebuild(group: Group, placed: readonly PlacedInstance[]): void {
    if (placed.length > GROUP_CAPACITY) {
      throw new Error(`光追场景里有 ${placed.length} 个实例，上限 ${GROUP_CAPACITY}`);
    }
    const index = group === 'still' ? 0 : 1;
    const nodeBase = 1 + index * GROUP_CAPACITY;
    const instanceBase = index * GROUP_CAPACITY;
    const bounds = new Float32Array(placed.length * 6);
    placed.forEach((instance, i) => bounds.set(instance.bounds, i * 6));

    if (placed.length > 0) {
      const { nodes, order } = buildBvh(bounds, { leafSize: 1, maxDepth: TOP_LEVEL_DEPTH - 1 });
      this.nodes.write(nodeBase * NODE_WORDS, relocateNodes(nodes, nodeBase, instanceBase));
      const records = new Uint32Array(placed.length * INSTANCE_WORDS);
      order.forEach((from, to) => records.set(placed[from].record, to * INSTANCE_WORDS));
      this.instances.write(instanceBase * INSTANCE_WORDS, records);
    }
    this.linkRoot(index, nodeBase, bounds);
  }

  private linkRoot(index: number, nodeBase: number, bounds: Float32Array): void {
    const isEmpty = bounds.length === 0;
    const floats = new Float32Array(this.root.buffer);
    for (let axis = 0; axis < 3; axis++) {
      let [low, high] = isEmpty ? [UNREACHABLE, UNREACHABLE] : [Infinity, -Infinity];
      for (let i = axis; i < bounds.length; i += 6) {
        low = Math.min(low, bounds[i]);
        high = Math.max(high, bounds[i + 3]);
      }
      floats[index * 8 + axis] = low;
      floats[index * 8 + 4 + axis] = high;
    }
    this.root[index === 0 ? LEFT_CHILD : RIGHT_CHILD] = isEmpty ? leafReference(0, 1) : nodeBase;
    this.nodes.write(0, this.root);
  }
}
