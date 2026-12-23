/**
 * 光追数据在显存里的格式。和 shaders/trace/format.wgsl 一一对应，改一处必须改另一处，
 * tests/lighting-gi 里的对照测试会查出不一致。
 *
 * 两级树共用一种节点：一个节点装两个孩子的包围盒，走一步就能决定先进哪边。
 *
 *   节点 16 个字    leftMin.xyz left | leftMax.xyz right | rightMin.xyz 0 | rightMax.xyz 0
 *   三角形 12 个字  v0.xyz n0       | e1.xyz n1         | e2.xyz n2
 *   实例 16 个字    世界到物体 3×4（按行） | root materialBase 0 0
 *
 * 孩子编号：最高位为 0 是内部节点的下标；为 1 是叶子，30–28 位是数量减一，其余是第一个图元的下标。
 */
export const NODE_WORDS = 16;
export const TRIANGLE_WORDS = 12;
export const INSTANCE_WORDS = 16;

export const LEFT_CHILD = 3;
export const RIGHT_CHILD = 7;

const LEAF_BIT = 0x80000000;
const COUNT_SHIFT = 28;
const FIRST_MASK = 0x0fffffff;

/** 一片叶子最多放几个图元，受编号里 3 位数量的限制。 */
export const LEAF_CAPACITY = 8;

/** 遍历栈的深度。顶层树和底层树的最大深度加起来不能超过它。 */
export const TOP_LEVEL_DEPTH = 16;
export const BOTTOM_LEVEL_DEPTH = 32;
export const STACK_SIZE = TOP_LEVEL_DEPTH + BOTTOM_LEVEL_DEPTH;

/** 单侧叶子树里空着的那个孩子：盒子缩成极远处的一个点，任何有限长的光线都碰不到。 */
export const UNREACHABLE = 1e30;

export function leafReference(first: number, count: number): number {
  if (count < 1 || count > LEAF_CAPACITY)
    throw new Error(`叶子里有 ${count} 个图元，只能放 1–${LEAF_CAPACITY}`);
  if (first > FIRST_MASK) throw new Error(`图元下标 ${first} 超出光追格式的范围`);
  return (LEAF_BIT | ((count - 1) << COUNT_SHIFT) | first) >>> 0;
}

export function isLeaf(reference: number): boolean {
  return reference >= LEAF_BIT;
}

export function leafFirst(reference: number): number {
  return reference & FIRST_MASK;
}

export function leafCount(reference: number): number {
  return ((reference >>> COUNT_SHIFT) & 7) + 1;
}

/** 把一棵从 0 编号的树挪到大缓冲里的新位置。 */
export function relocateNodes(nodes: Uint32Array, nodeBase: number, primitiveBase: number): Uint32Array {
  const moved = nodes.slice();
  for (let node = 0; node < moved.length; node += NODE_WORDS) {
    for (const child of [LEFT_CHILD, RIGHT_CHILD]) {
      const reference = moved[node + child];
      moved[node + child] = isLeaf(reference)
        ? leafReference(leafFirst(reference) + primitiveBase, leafCount(reference))
        : reference + nodeBase;
    }
  }
  return moved;
}

/** 法线压成 24 位八面体（每轴 12 位），高 8 位留给调用者。 */
export function packNormal(x: number, y: number, z: number, extra: number): number {
  const scale = 1 / Math.max(Math.abs(x) + Math.abs(y) + Math.abs(z), 1e-20);
  let [u, v] = [x * scale, y * scale];
  if (z < 0) {
    [u, v] = [(1 - Math.abs(v)) * (u >= 0 ? 1 : -1), (1 - Math.abs(u)) * (v >= 0 ? 1 : -1)];
  }
  const quantize = (value: number): number => Math.round((value * 0.5 + 0.5) * 4095);
  return ((extra << 24) | (quantize(v) << 12) | quantize(u)) >>> 0;
}
