import { MeshoptSimplifier } from 'meshoptimizer';
import { mat4, quat, type Mat4 } from 'wgpu-matrix';
import type { MeshPrimitive, ModelNode } from '#engine';
import type { TriangleSet } from './triangles.ts';

/** 建树只用得到的那部分模型数据，发给 Worker 时少复制一些。 */
export type SourcePrimitive = Pick<
  MeshPrimitive,
  'positions' | 'normals' | 'indices' | 'joints' | 'weights' | 'material'
>;

export type NodePlacement = Pick<ModelNode, 'parent' | 'translation' | 'rotation' | 'scale'>;

export interface SourceNode extends NodePlacement {
  readonly skin?: number;
  readonly primitives: readonly SourcePrimitive[];
}

export interface SourceModel {
  readonly name: string;
  readonly nodes: readonly SourceNode[];
}

/** 一块刚体跟着谁走。 */
export type Anchor =
  | { readonly kind: 'model' }
  | { readonly kind: 'node'; readonly node: number }
  | { readonly kind: 'joint'; readonly skin: number; readonly joint: number };

export interface GeometryPart {
  readonly anchor: Anchor;
  readonly triangles: TriangleSet;
}

export interface ModelGeometry {
  readonly parts: readonly GeometryPart[];
  /** 三角形里的材质槽对应的材质名。 */
  readonly materials: readonly string[];
}

export interface GeometryOptions {
  /** 低模允许偏离原模型多少，米。要小于最薄的铁皮，不然会漏光。 */
  readonly proxyError: number;
  /** 只收这些材质的三角形。 */
  readonly materials: ReadonlySet<string>;
  /** 模型的节点会动：每个节点单独成块。不会动的整个模型合成一块，树的质量最好。 */
  readonly articulated: boolean;
}

/** 三角形里的材质槽只有 8 位。 */
const MAX_MATERIALS = 256;

/** 简化器是 WASM，用之前要等它载入。 */
export const geometryReady: Promise<void> = MeshoptSimplifier.ready;

/**
 * 把模型拆成若干块刚体。蒙皮网格按每个三角形的主骨头拆开，各块跟着骨头走：
 * 关节处会有细缝，但只用于间接光和反射，看不出来；换来的是怪物动起来只用更新矩阵，不用重建底层树。
 */
export function extractGeometry(model: SourceModel, options: GeometryOptions): ModelGeometry {
  const materials: string[] = [];
  const parts = new Map<string, PartBuilder>();
  const restPose = restMatrices(model.nodes);

  model.nodes.forEach((node, index) => {
    for (const primitive of node.primitives) {
      if (!options.materials.has(primitive.material)) continue;
      const slot = materialSlot(materials, primitive.material, model.name);
      const place = placement(primitive, node, index, restPose[index], options.articulated);
      for (const [corners, placed] of trianglesOf(primitive, place, options.proxyError)) {
        const key = JSON.stringify(placed.anchor);
        const part = parts.get(key) ?? new PartBuilder(placed.anchor);
        parts.set(key, part);
        part.add(primitive, corners, placed, slot);
      }
    }
  });
  return { parts: [...parts.values()].map((part) => part.finish()), materials };
}

/** 静止姿态，格式和 TracedModel.pose 一样。 */
export function restPose(nodes: readonly NodePlacement[]): Float32Array {
  return new Float32Array(restMatrices(nodes).flatMap((matrix) => [...matrix]));
}

/** 各节点在模型空间的矩阵，按节点自带的变换算。 */
function restMatrices(nodes: readonly NodePlacement[]): Mat4[] {
  const matrices: Mat4[] = [];
  for (const { parent, translation, rotation, scale } of nodes) {
    const local = mat4.translation([translation[0], translation[1], translation[2]]);
    mat4.multiply(local, mat4.fromQuat(quat.create(...asQuad(rotation))), local);
    mat4.scale(local, [scale[0], scale[1], scale[2]], local);
    matrices.push(parent < 0 ? local : mat4.multiply(matrices[parent], local));
  }
  return matrices;
}

interface Placement {
  readonly anchor: Anchor;
  /** 从网格空间换到这块刚体的局部空间；没有表示两者相同。 */
  readonly transform?: { readonly position: Mat4; readonly normal: Mat4 };
}

/** 给定三角形三个角的顶点下标，决定这个三角形归哪块。 */
type PlaceTriangle = (corners: readonly [number, number, number]) => Placement;

function placement(
  primitive: SourcePrimitive,
  node: SourceNode,
  index: number,
  rest: Mat4,
  articulated: boolean,
): PlaceTriangle {
  const { skin } = node;
  const { joints, weights } = primitive;
  if (skin !== undefined && joints && weights) {
    // 顶点留在绑定姿态的空间，实例矩阵再乘逆绑定矩阵
    return (corners) => {
      const joint = dominantJoint(corners, joints, weights);
      return { anchor: { kind: 'joint', skin, joint } };
    };
  }
  const place: Placement = articulated
    ? { anchor: { kind: 'node', node: index } }
    : {
        anchor: { kind: 'model' },
        transform: { position: rest, normal: mat4.transpose(mat4.inverse(rest)) },
      };
  return () => place;
}

function dominantJoint(corners: readonly number[], joints: Uint16Array, weights: Float32Array): number {
  const totals = new Map<number, number>();
  for (const vertex of corners) {
    for (let i = vertex * 4; i < vertex * 4 + 4; i++) {
      totals.set(joints[i], (totals.get(joints[i]) ?? 0) + weights[i]);
    }
  }
  return [...totals].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
}

function* trianglesOf(
  primitive: SourcePrimitive,
  place: PlaceTriangle,
  proxyError: number,
): Generator<[[number, number, number], Placement]> {
  const indices = simplify(primitive, proxyError);
  for (let i = 0; i < indices.length; i += 3) {
    const corners: [number, number, number] = [indices[i], indices[i + 1], indices[i + 2]];
    yield [corners, place(corners)];
  }
}

function simplify({ indices, positions }: SourcePrimitive, proxyError: number): Uint32Array {
  if (proxyError <= 0) return indices;
  const [simplified] = MeshoptSimplifier.simplify(indices, positions, 3, 0, proxyError, ['ErrorAbsolute']);
  // 比误差还小的零件会被简化没；留着原样，免得整个东西从反射里消失
  return simplified.length > 0 ? simplified : indices;
}

function materialSlot(materials: string[], name: string, model: string): number {
  const known = materials.indexOf(name);
  if (known >= 0) return known;
  if (materials.length >= MAX_MATERIALS) throw new Error(`模型 ${model} 的材质超过 ${MAX_MATERIALS} 种`);
  return materials.push(name) - 1;
}

class PartBuilder {
  private readonly anchor: Anchor;
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly materials: number[] = [];

  constructor(anchor: Anchor) {
    this.anchor = anchor;
  }

  add(
    { positions, normals }: SourcePrimitive,
    corners: readonly number[],
    { transform }: Placement,
    material: number,
  ): void {
    for (const vertex of corners) {
      this.positions.push(...transformed(positions, vertex, transform?.position, 1));
      this.normals.push(...transformed(normals, vertex, transform?.normal, 0));
    }
    this.materials.push(material);
  }

  finish(): GeometryPart {
    return {
      anchor: this.anchor,
      triangles: {
        positions: new Float32Array(this.positions),
        normals: new Float32Array(this.normals),
        materials: new Uint8Array(this.materials),
      },
    };
  }
}

function transformed(values: Float32Array, vertex: number, m: Mat4 | undefined, w: 0 | 1): number[] {
  const [x, y, z] = values.subarray(vertex * 3, vertex * 3 + 3);
  if (!m) return [x, y, z];
  return [0, 1, 2].map((row) => m[row] * x + m[row + 4] * y + m[row + 8] * z + m[row + 12] * w);
}

function asQuad(value: ArrayLike<number>): [number, number, number, number] {
  return [value[0], value[1], value[2], value[3]];
}
