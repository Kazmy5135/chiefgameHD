import { buildBvh } from './bvhBuilder.ts';
import { BOTTOM_LEVEL_DEPTH } from './format.ts';
import {
  extractGeometry,
  type Anchor,
  type GeometryOptions,
  type GeometryPart,
  type SourceModel,
} from './modelGeometry.ts';
import { packTriangles, triangleBounds } from './triangles.ts';

/** 底层树的一片叶子最多几个三角形。 */
const TRIANGLES_PER_LEAF = 4;

/** 建好底层树的一块刚体，还没放进总表：节点下标和三角形下标都从 0 起。 */
export interface BuiltPart {
  readonly anchor: Anchor;
  readonly nodes: Uint32Array<ArrayBuffer>;
  readonly triangles: Uint32Array<ArrayBuffer>;
  /** 局部空间包围盒，min.xyz max.xyz。 */
  readonly bounds: Float32Array<ArrayBuffer>;
}

export interface BuiltGeometry {
  readonly parts: readonly BuiltPart[];
  /** 三角形里的材质槽对应的材质名。 */
  readonly materials: readonly string[];
}

/** 给一个模型建底层树。大模型要几百毫秒，页面里放在 Worker 中跑，见 geometryWorkers.ts。 */
export function buildGeometry(model: SourceModel, options: GeometryOptions): BuiltGeometry {
  const { parts, materials } = extractGeometry(model, options);
  return { materials, parts: parts.map(buildPart) };
}

function buildPart({ anchor, triangles }: GeometryPart): BuiltPart {
  const bounds = triangleBounds(triangles);
  const { nodes, order } = buildBvh(bounds, { leafSize: TRIANGLES_PER_LEAF, maxDepth: BOTTOM_LEVEL_DEPTH });
  return { anchor, nodes, triangles: packTriangles(triangles, order), bounds: unionBounds(bounds) };
}

function unionBounds(bounds: Float32Array): Float32Array<ArrayBuffer> {
  const union = new Float32Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
  for (let i = 0; i < bounds.length; i += 6) {
    for (let axis = 0; axis < 3; axis++) {
      union[axis] = Math.min(union[axis], bounds[i + axis]);
      union[axis + 3] = Math.max(union[axis + 3], bounds[i + axis + 3]);
    }
  }
  return union;
}
