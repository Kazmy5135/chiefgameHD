import { mat4, type Mat4 } from 'wgpu-matrix';
import type { MeshPrimitive, ModelAsset, ModelNode, Triple } from '#engine';
import type {
  SurfaceAverage,
  TraceSource,
  TracedModel,
} from '../../../src/plugins/lighting-gi/trace/traceSource.ts';

/** 参数曲面：u、v 都在 0–1，返回位置。法线由相邻点差分得到。 */
type Surface = (u: number, v: number) => Triple;

export function gridMesh(
  surface: Surface,
  columns: number,
  rows: number,
  material = 'default',
): MeshPrimitive {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) {
      const [u, v] = [column / columns, row / rows];
      positions.push(...surface(u, v));
      normals.push(...surfaceNormal(surface, u, v));
      if (row === rows || column === columns) continue;
      const a = row * (columns + 1) + column;
      const b = a + columns + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return primitive(positions, normals, indices, material);
}

function surfaceNormal(surface: Surface, u: number, v: number): Triple {
  const step = 1e-3;
  const difference = (a: Triple, b: Triple): Triple => [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  // 往中间靠一点再差分，极点处也有定义
  const [cu, cv] = [clamp(u, step, 1 - step), clamp(v, step, 1 - step)];
  const du = difference(surface(cu - step, cv), surface(cu + step, cv));
  const dv = difference(surface(cu, cv - step), surface(cu, cv + step));
  const n: Triple = [
    dv[1] * du[2] - dv[2] * du[1],
    dv[2] * du[0] - dv[0] * du[2],
    dv[0] * du[1] - dv[1] * du[0],
  ];
  const length = Math.hypot(...n);
  return [n[0] / length, n[1] / length, n[2] / length];
}

function primitive(
  positions: number[],
  normals: number[],
  indices: number[],
  material: string,
): MeshPrimitive {
  const count = positions.length / 3;
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    tangents: new Float32Array(count * 4),
    uvs: new Float32Array(count * 2),
    indices: new Uint32Array(indices),
    material,
  };
}

/** 盒子，每面单独的顶点，和常见建模软件导出的一样。 */
export function box(size: Triple, center: Triple = [0, 0, 0], material = 'default'): MeshPrimitive {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (let axis = 0; axis < 3; axis++) {
    for (const side of [-1, 1]) {
      const base = positions.length / 3;
      for (const [s, t] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        const corner: Triple = [0, 0, 0];
        corner[axis] = side;
        corner[(axis + 1) % 3] = s;
        corner[(axis + 2) % 3] = t;
        positions.push(...corner.map((value, i) => center[i] + (value * size[i]) / 2));
        const normal: Triple = [0, 0, 0];
        normal[axis] = side;
        normals.push(...normal);
      }
      const order = side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      indices.push(...order.map((corner) => base + corner));
    }
  }
  return primitive(positions, normals, indices, material);
}

/** 单层薄片做的半球罩，没有厚度，像灰模里的穹顶。 */
export function domeSheet(
  radius: number,
  height: number,
  segments = 48,
  material = 'default',
): MeshPrimitive {
  return gridMesh(
    (u, v) => {
      const [angle, lift] = [u * 2 * Math.PI, (v * Math.PI) / 2];
      return [
        Math.cos(angle) * Math.cos(lift) * radius,
        Math.sin(lift) * height,
        Math.sin(angle) * Math.cos(lift) * radius,
      ];
    },
    segments,
    segments / 4,
    material,
  );
}

/** 竖着的圆筒，两头不封。 */
export function tube(radius: number, height: number, segments = 32, material = 'default'): MeshPrimitive {
  return gridMesh(
    (u, v) => [Math.cos(u * 2 * Math.PI) * radius, v * height, Math.sin(u * 2 * Math.PI) * radius],
    segments,
    2,
    material,
  );
}

export function sphere(radius: number, segments = 24, material = 'default'): MeshPrimitive {
  return gridMesh(
    (u, v) => {
      const [angle, lift] = [u * 2 * Math.PI, (v - 0.5) * Math.PI];
      const ring = Math.cos(lift) * radius;
      return [Math.cos(angle) * ring, Math.sin(lift) * radius, Math.sin(angle) * ring];
    },
    segments,
    segments / 2,
    material,
  );
}

export function model(name: string, ...primitives: MeshPrimitive[]): ModelAsset {
  return { name, nodes: [node({ primitives })], skins: [], clips: new Map() };
}

export function node(overrides: Partial<ModelNode> = {}): ModelNode {
  return {
    name: 'node',
    parent: -1,
    translation: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
    primitives: [],
    ...overrides,
  };
}

export const GREY: SurfaceAverage = {
  albedo: [0.5, 0.5, 0.5],
  roughness: 0.8,
  metallic: 0,
  emissive: [0, 0, 0],
  emissiveIsLit: false,
};

/** 手摆的光追场景，代替引擎。 */
export class FakeSource implements TraceSource {
  readonly traced = new Map<number, TracedModel>();
  readonly averages: Record<string, SurfaceAverage>;

  constructor(averages: Record<string, SurfaceAverage> = { default: GREY }) {
    this.averages = averages;
  }

  add(asset: ModelAsset, world: Mat4 = mat4.identity(), extra: Partial<TracedModel> = {}): number {
    const key = this.traced.size + 1;
    this.traced.set(key, { key, model: asset, world, ...extra });
    return key;
  }

  move(key: number, world: Mat4): void {
    this.traced.set(key, { ...this.traced.get(key)!, world });
  }

  models(): Iterable<TracedModel> {
    return this.traced.values();
  }

  materialAverage(name: string): SurfaceAverage {
    const average = this.averages[name];
    if (!average) throw new Error(`没有材质 ${name}`);
    return average;
  }
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
