import { vec3 } from 'wgpu-matrix';
import type { MeshPrimitive, ModelAsset } from './model.ts';

export type Point3 = readonly [number, number, number];

export interface SurfacePoint {
  readonly position: Point3;
  readonly normal: Point3;
  readonly uv?: readonly [number, number];
}

/** 拼装程序化网格。正面是逆时针；切线在 build 时统一计算。 */
export class GeometryBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly indices: number[] = [];

  vertex({ position, normal, uv = [0, 0] }: SurfacePoint): number {
    this.positions.push(...position);
    this.normals.push(...normal);
    this.uvs.push(...uv);
    return this.positions.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number): this {
    this.indices.push(a, b, c);
    return this;
  }

  /** 由参数方程生成一片网格。u 向右、v 向上时，看向正面。 */
  grid(columns: number, rows: number, surface: (u: number, v: number) => SurfacePoint): this {
    const first = this.positions.length / 3;
    for (let row = 0; row <= rows; row++) {
      for (let column = 0; column <= columns; column++) {
        const [u, v] = [column / columns, row / rows];
        this.vertex({ uv: [u, v], ...surface(u, v) });
      }
    }
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const a = first + row * (columns + 1) + column;
        const above = a + columns + 1;
        this.triangle(a, a + 1, above + 1).triangle(a, above + 1, above);
      }
    }
    return this;
  }

  build(material = 'default'): MeshPrimitive {
    const positions = new Float32Array(this.positions);
    const normals = new Float32Array(this.normals);
    const uvs = new Float32Array(this.uvs);
    const indices = new Uint32Array(this.indices);
    return {
      positions,
      normals,
      uvs,
      indices,
      material,
      tangents: computeTangents(positions, normals, uvs, indices),
    };
  }
}

/** 只有一个节点的模型；primitives 可以用不同材质。 */
export function singleNodeModel(name: string, primitives: readonly MeshPrimitive[]): ModelAsset {
  const node = {
    name,
    parent: -1,
    translation: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
    primitives,
  };
  return { name, nodes: [node], skins: [], clips: new Map(), materials: new Map() };
}

export function computeNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [indices[i], indices[i + 1], indices[i + 2]];
    const [a, b, c] = corners.map((index) => positions.subarray(index * 3, index * 3 + 3));
    const face = vec3.cross(vec3.subtract(b, a), vec3.subtract(c, a));
    for (const index of corners) for (let k = 0; k < 3; k++) normals[index * 3 + k] += face[k];
  }
  for (let i = 0; i < normals.length; i += 3) {
    const normal = normals.subarray(i, i + 3);
    vec3.normalize(normal, normal);
  }
  return normals;
}

/** 按 UV 方向累加出切线，再对法线正交化。UV 退化处任取一个垂直方向。 */
export function computeTangents(
  positions: Float32Array,
  normals: Float32Array,
  uvs: Float32Array,
  indices: Uint32Array,
): Float32Array {
  const count = positions.length / 3;
  const along = new Float32Array(count * 3);
  const across = new Float32Array(count * 3);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
    const [du1, dv1] = [uvs[b * 2] - uvs[a * 2], uvs[b * 2 + 1] - uvs[a * 2 + 1]];
    const [du2, dv2] = [uvs[c * 2] - uvs[a * 2], uvs[c * 2 + 1] - uvs[a * 2 + 1]];
    const determinant = du1 * dv2 - du2 * dv1;
    if (Math.abs(determinant) < 1e-12) continue;
    for (let k = 0; k < 3; k++) {
      const e1 = positions[b * 3 + k] - positions[a * 3 + k];
      const e2 = positions[c * 3 + k] - positions[a * 3 + k];
      const tangent = (e1 * dv2 - e2 * dv1) / determinant;
      const bitangent = (e2 * du1 - e1 * du2) / determinant;
      for (const vertex of [a, b, c]) {
        along[vertex * 3 + k] += tangent;
        across[vertex * 3 + k] += bitangent;
      }
    }
  }
  const tangents = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const normal = normals.subarray(i * 3, i * 3 + 3);
    const raw = along.subarray(i * 3, i * 3 + 3);
    let tangent = vec3.subtract(raw, vec3.mulScalar(normal, vec3.dot(normal, raw)));
    if (vec3.length(tangent) < 1e-6) {
      tangent = vec3.cross(normal, Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
    }
    tangents.set(vec3.normalize(tangent), i * 4);
    const isMirrored = vec3.dot(vec3.cross(normal, tangent), across.subarray(i * 3, i * 3 + 3)) < 0;
    tangents[i * 4 + 3] = isMirrored ? -1 : 1;
  }
  return tangents;
}

/** 几段网格合起来的包围球 [x, y, z, 半径]：包围盒的中心，到最远顶点的距离。 */
export function boundingSphere(meshes: readonly Float32Array[]): Float32Array {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const positions of meshes) {
    for (let i = 0; i < positions.length; i++) {
      low[i % 3] = Math.min(low[i % 3], positions[i]);
      high[i % 3] = Math.max(high[i % 3], positions[i]);
    }
  }
  const center = low.map((value, k) => (value + high[k]) / 2);
  let radius = 0;
  for (const positions of meshes) {
    for (let i = 0; i < positions.length; i += 3) {
      const [x, y, z] = [
        positions[i] - center[0],
        positions[i + 1] - center[1],
        positions[i + 2] - center[2],
      ];
      radius = Math.max(radius, Math.hypot(x, y, z));
    }
  }
  return new Float32Array([...center, radius]);
}
