import { mat4, type Mat4 } from 'wgpu-matrix';
import type { Entity, ModelAsset } from '#engine';
import { buildBvh } from './bvhBuilder.ts';
import { BOTTOM_LEVEL_DEPTH, INSTANCE_WORDS, NODE_WORDS, TRIANGLE_WORDS, relocateNodes } from './format.ts';
import { extractGeometry, restPose, type Anchor, type GeometryPart } from './modelGeometry.ts';
import { TOP_LEVEL_NODES, TopLevel, type PlacedInstance } from './topLevel.ts';
import type { TraceSource, TracedModel, TracedSurface } from './traceSource.ts';
import { packTriangles, triangleBounds } from './triangles.ts';
import { WordStore } from './wordStore.ts';

/** 底层树的一片叶子最多几个三角形。 */
const TRIANGLES_PER_LEAF = 4;
/** 材质记录：albedo.rgb 和漫反射全局光照里自发光算几成 | emissive.rgb 空一个。 */
const MATERIAL_WORDS = 8;

/** 建好底层树的一块刚体。 */
interface BottomLevel {
  readonly anchor: Anchor;
  readonly root: number;
  /** 局部空间包围盒，min.xyz max.xyz。 */
  readonly bounds: Float32Array;
}

interface TracedGeometry {
  readonly parts: readonly BottomLevel[];
  readonly materials: readonly string[];
}

/** 上一帧摆在场景里的一个模型。 */
interface Placement {
  readonly traced: TracedModel;
  readonly world: Float32Array;
  readonly isMoving: boolean;
  readonly instances: readonly PlacedInstance[];
}

export interface TraceSceneOptions {
  /** 低模误差，米。 */
  readonly proxyError: number;
}

/**
 * 光追用的场景：几何、材质、两级 BVH，全部是显存格式的内存镜像，不碰 WebGPU。
 * 底层树每个模型建一次；顶层树每帧更新，静止的部分没变就不动。
 */
export class TraceScene {
  readonly nodes = new WordStore();
  readonly triangles = new WordStore();
  readonly instances = new WordStore();
  readonly materials = new WordStore();
  private readonly options: TraceSceneOptions;
  private readonly topLevel: TopLevel;
  /** 同一个模型按「哪些材质参与、节点动不动」可能有几份。 */
  private readonly geometries = new Map<ModelAsset, Map<string, TracedGeometry>>();
  private readonly materialSets = new Map<string, number>();
  private placements = new Map<Entity, Placement>();

  constructor(options: TraceSceneOptions) {
    this.options = options;
    this.topLevel = new TopLevel(this.nodes, this.instances);
  }

  update(source: TraceSource): void {
    const next = new Map<Entity, Placement>();
    let stillChanged = false;
    for (const traced of source.models()) {
      const previous = this.placements.get(traced.key);
      const placement = this.place(traced, previous);
      next.set(traced.key, placement);
      stillChanged ||= placement !== previous && !(previous?.isMoving && placement.isMoving);
    }
    for (const [key, { isMoving }] of this.placements) stillChanged ||= !isMoving && !next.has(key);
    const hadMoving = [...this.placements.values()].some(({ isMoving }) => isMoving);
    this.placements = next;

    const instancesOf = (moving: boolean): PlacedInstance[] =>
      [...next.values()].filter(({ isMoving }) => isMoving === moving).flatMap(({ instances }) => instances);
    if (stillChanged) this.topLevel.rebuild('still', instancesOf(false));
    const moving = instancesOf(true);
    if (moving.length > 0 || hadMoving) this.topLevel.rebuild('moving', moving);
  }

  /** 没变就原样返回上一帧的。动过一次的以后都算会动，免得来回重建静止的大树。 */
  private place(traced: TracedModel, previous: Placement | undefined): Placement {
    const isSame =
      previous?.traced.model === traced.model &&
      previous.traced.surfaces === traced.surfaces &&
      !traced.pose &&
      !previous.traced.pose;
    if (isSame && mat4.equals(previous.world, traced.world)) return previous;
    const isMoving = traced.pose !== undefined || previous !== undefined;
    const geometry = this.geometryOf(traced);
    const materialBase = this.materialBaseOf(geometry.materials, traced.surfaces);
    const pose = traced.pose ?? restPose(traced.model.nodes);
    const instances = geometry.parts.map((part) => {
      const matrix = mat4.multiply(traced.world, anchorMatrix(part.anchor, traced.model, pose));
      return placeInstance(part, matrix, materialBase);
    });
    return { traced, world: Float32Array.from(traced.world), isMoving, instances };
  }

  private geometryOf({ model, pose, surfaces }: TracedModel): TracedGeometry {
    const articulated = pose !== undefined;
    const key = [articulated, ...surfaces.keys()].join('\n');
    const variants = this.geometries.get(model) ?? new Map<string, TracedGeometry>();
    this.geometries.set(model, variants);
    let geometry = variants.get(key);
    if (!geometry) {
      const { proxyError } = this.options;
      const { parts, materials } = extractGeometry(model, {
        proxyError,
        articulated,
        materials: new Set(surfaces.keys()),
      });
      geometry = { materials, parts: parts.map((part) => this.buildBottomLevel(part)) };
      variants.set(key, geometry);
    }
    return geometry;
  }

  private buildBottomLevel({ anchor, triangles }: GeometryPart): BottomLevel {
    const bounds = triangleBounds(triangles);
    const { nodes, order } = buildBvh(bounds, { leafSize: TRIANGLES_PER_LEAF, maxDepth: BOTTOM_LEVEL_DEPTH });
    const triangleBase = this.triangles.append(packTriangles(triangles, order)) / TRIANGLE_WORDS;
    const root = this.nodes.length / NODE_WORDS;
    if (root < TOP_LEVEL_NODES) throw new Error('底层树不能占用顶层树的位置');
    this.nodes.append(relocateNodes(nodes, root, triangleBase));
    return { anchor, root, bounds: unionBounds(bounds) };
  }

  /** 同一套材质只写一次；三角形里的材质槽加上这个起点就是材质表下标。 */
  private materialBaseOf(names: readonly string[], surfaces: TracedModel['surfaces']): number {
    const records = names.map((name) => packSurface(surfaces.get(name)!));
    const key = records.join('\n');
    let base = this.materialSets.get(key);
    if (base === undefined) {
      base = this.materials.length / MATERIAL_WORDS;
      for (const record of records) this.materials.append(record);
      this.materialSets.set(key, base);
    }
    return base;
  }
}

function anchorMatrix(anchor: Anchor, model: ModelAsset, pose: Float32Array): Mat4 {
  if (anchor.kind === 'model') return mat4.identity();
  if (anchor.kind === 'node') return matrixAt(pose, anchor.node);
  const { joints, inverseBindMatrices } = model.skins[anchor.skin];
  return mat4.multiply(matrixAt(pose, joints[anchor.joint]), matrixAt(inverseBindMatrices, anchor.joint));
}

function matrixAt(matrices: Float32Array, index: number): Mat4 {
  return matrices.subarray(index * 16, index * 16 + 16);
}

function placeInstance(part: BottomLevel, matrix: Mat4, materialBase: number): PlacedInstance {
  const record = new Uint32Array(INSTANCE_WORDS);
  const rows = new Float32Array(record.buffer);
  const inverse = mat4.inverse(matrix);
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 4; column++) rows[row * 4 + column] = inverse[column * 4 + row];
  }
  record[12] = part.root;
  record[13] = materialBase;
  return { record, bounds: worldBounds(part.bounds, matrix) };
}

/** 盒子变换后的外包盒。稍微放大，抵消逆矩阵和单精度的舍入。 */
function worldBounds(local: Float32Array, matrix: Mat4): Float32Array {
  const bounds = new Float32Array(6);
  for (let axis = 0; axis < 3; axis++) {
    let [low, high] = [matrix[12 + axis], matrix[12 + axis]];
    for (let column = 0; column < 3; column++) {
      const a = matrix[column * 4 + axis] * local[column];
      const b = matrix[column * 4 + axis] * local[column + 3];
      low += Math.min(a, b);
      high += Math.max(a, b);
    }
    const slack = 1e-4 + Math.max(Math.abs(low), Math.abs(high)) * 1e-6;
    bounds[axis] = low - slack;
    bounds[axis + 3] = high + slack;
  }
  return bounds;
}

function unionBounds(bounds: Float32Array): Float32Array {
  const union = new Float32Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
  for (let i = 0; i < bounds.length; i += 6) {
    for (let axis = 0; axis < 3; axis++) {
      union[axis] = Math.min(union[axis], bounds[i + axis]);
      union[axis + 3] = Math.max(union[axis + 3], bounds[i + axis + 3]);
    }
  }
  return union;
}

function packSurface({ albedo, emissive, emissiveIsLit }: TracedSurface): Uint32Array {
  const values = new Float32Array([...albedo, emissiveIsLit ? 0 : 1, ...emissive, 0]);
  return new Uint32Array(values.buffer);
}
