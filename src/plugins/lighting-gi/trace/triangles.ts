import { TRIANGLE_WORDS, packNormal } from './format.ts';

/** 一批三角形，已换到同一个局部空间。光追只要低模，所以不留索引。 */
export interface TriangleSet {
  /** 每个三角形 9 个数。 */
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** 每个三角形的材质槽，指向模型自己的材质名单。 */
  readonly materials: Uint8Array;
}

/** 三角形属于封闭的实心体，背面就是「在物体里面」；否则是单层薄片，两面都是正经表面。 */
const FLAG_CLOSED = 1;
/** 相距这么近的顶点算同一个，米。 */
const WELD_DISTANCE = 1e-4;

export function triangleCount(set: TriangleSet): number {
  return set.materials.length;
}

export function triangleBounds(set: TriangleSet): Float32Array {
  const count = triangleCount(set);
  const bounds = new Float32Array(count * 6);
  for (let triangle = 0; triangle < count; triangle++) {
    for (let axis = 0; axis < 3; axis++) {
      const at = triangle * 9 + axis;
      const [a, b, c] = [set.positions[at], set.positions[at + 3], set.positions[at + 6]];
      bounds[triangle * 6 + axis] = Math.min(a, b, c);
      bounds[triangle * 6 + axis + 3] = Math.max(a, b, c);
    }
  }
  return bounds;
}

/** 按 BVH 给出的顺序写成显存格式，见 format.ts。 */
export function packTriangles(set: TriangleSet, order: Uint32Array): Uint32Array<ArrayBuffer> {
  const floats = new Float32Array(order.length * TRIANGLE_WORDS);
  const words = new Uint32Array(floats.buffer);
  const closed = findClosedTriangles(set.positions);
  const { positions, normals } = set;
  order.forEach((triangle, slot) => {
    const from = triangle * 9;
    const to = slot * TRIANGLE_WORDS;
    for (let axis = 0; axis < 3; axis++) {
      const origin = positions[from + axis];
      floats[to + axis] = origin;
      floats[to + 4 + axis] = positions[from + 3 + axis] - origin;
      floats[to + 8 + axis] = positions[from + 6 + axis] - origin;
    }
    const extras = [set.materials[triangle], closed[triangle] ? FLAG_CLOSED : 0, 0];
    extras.forEach((extra, corner) => {
      const n = from + corner * 3;
      words[to + corner * 4 + 3] = packNormal(normals[n], normals[n + 1], normals[n + 2], extra);
    });
  });
  return words;
}

/**
 * 找出属于封闭壳体的三角形：一块相连的网格里，每条边都恰好被偶数个三角形共用。
 * 灰模里的穹顶、炉筒是单层薄片，正式模型大多有厚度，两种都要能正确处理。
 */
export function findClosedTriangles(positions: Float32Array): Uint8Array {
  const corners = weld(positions);
  const count = corners.length / 3;
  const groups = new DisjointSets(count);
  const edges = new Map<number, { triangle: number; uses: number }>();
  for (let corner = 0; corner < corners.length; corner++) {
    const triangle = Math.floor(corner / 3);
    const a = corners[corner];
    const b = corners[triangle * 3 + ((corner + 1) % 3)];
    if (a === b) continue;
    const key = Math.min(a, b) * corners.length + Math.max(a, b);
    const edge = edges.get(key);
    if (edge) {
      edge.uses++;
      groups.union(edge.triangle, triangle);
    } else edges.set(key, { triangle, uses: 1 });
  }
  const isOpen = new Uint8Array(count);
  for (const { triangle, uses } of edges.values()) if (uses % 2 === 1) isOpen[groups.find(triangle)] = 1;
  return Uint8Array.from({ length: count }, (_, triangle) => 1 - isOpen[groups.find(triangle)]);
}

/** 给每个角一个编号，位置相同的角编号相同。 */
function weld(positions: Float32Array): Uint32Array {
  const ids = new Map<string, number>();
  const corners = new Uint32Array(positions.length / 3);
  for (let corner = 0; corner < corners.length; corner++) {
    const cell = [0, 1, 2].map((axis) => Math.round(positions[corner * 3 + axis] / WELD_DISTANCE));
    const key = cell.join();
    let id = ids.get(key);
    if (id === undefined) ids.set(key, (id = ids.size));
    corners[corner] = id;
  }
  return corners;
}

class DisjointSets {
  private readonly parents: Uint32Array;

  constructor(count: number) {
    this.parents = Uint32Array.from({ length: count }, (_, index) => index);
  }

  find(item: number): number {
    let root = item;
    while (this.parents[root] !== root) root = this.parents[root];
    while (this.parents[item] !== root) [this.parents[item], item] = [root, this.parents[item]];
    return root;
  }

  union(a: number, b: number): void {
    this.parents[this.find(a)] = this.find(b);
  }
}
