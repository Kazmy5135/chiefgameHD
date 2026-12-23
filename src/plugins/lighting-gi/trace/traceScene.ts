import { mat4, type Mat4 } from 'wgpu-matrix';
import type { Entity, ModelAsset } from '#engine';
import { INSTANCE_WORDS, NODE_WORDS, TRIANGLE_WORDS, relocateNodes } from './format.ts';
import type { BuiltPart } from './geometryBuild.ts';
import type { BuildGeometry } from './geometryWorkers.ts';
import { restPose, type Anchor } from './modelGeometry.ts';
import { TOP_LEVEL_NODES, TopLevel, type PlacedInstance } from './topLevel.ts';
import type { TraceSource, TracedModel, TracedSurface } from './traceSource.ts';
import { WordStore } from './wordStore.ts';
import { isInWorld } from './worldLimits.ts';

/** 材质记录：albedo.rgb 和漫反射全局光照里自发光算几成 | emissive.rgb 空一个。 */
const MATERIAL_WORDS = 8;
/** 三角形的第几个字的高 8 位是材质槽。 */
const MATERIAL_WORD = 3;

/** 底层树已经放进总表的一块刚体。 */
interface BottomLevel {
  readonly anchor: Anchor;
  readonly root: number;
  /** 局部空间包围盒，min.xyz max.xyz。 */
  readonly bounds: Float32Array;
}

interface TracedGeometry {
  readonly parts: readonly BottomLevel[];
  readonly materials: readonly string[];
  /** 没给姿态时用它。 */
  readonly restPose: Float32Array;
}

/** 一份几何：正在建，或者建好了。 */
interface Variant {
  geometry?: TracedGeometry;
  readonly ready: Promise<void>;
}

/** 上一帧摆在场景里的一个模型。会动的每帧原地改写，不重新分配。 */
interface Placement {
  traced: TracedModel;
  readonly geometry: TracedGeometry;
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
 * 底层树每个模型在 Worker 里建一次，没建好的先不参与；顶层树每帧更新，静止的部分没变就不动。
 */
export class TraceScene {
  readonly nodes = new WordStore();
  readonly triangles = new WordStore();
  readonly instances = new WordStore();
  readonly materials = new WordStore();
  private readonly options: TraceSceneOptions;
  private readonly build: BuildGeometry;
  private readonly topLevel: TopLevel;
  /** 同一个模型按「哪些材质参与、节点动不动」可能有几份。 */
  private readonly geometries = new Map<ModelAsset, Map<string, Variant>>();
  private readonly materialSets = new Map<string, number>();
  private placements = new Map<Entity, Placement>();

  constructor(options: TraceSceneOptions, build: BuildGeometry) {
    this.options = options;
    this.build = build;
    this.topLevel = new TopLevel(this.nodes, this.instances);
  }

  /** 等场景里现有的模型全部建好。截图前要等它，否则画面取决于 Worker 的快慢。 */
  async prepare(source: TraceSource): Promise<void> {
    await Promise.all([...source.models()].map((traced) => this.variantOf(traced).ready));
  }

  /** isFresh：切过镜头、从头开始的一帧，结果不能和之前跑过什么有关。 */
  update(source: TraceSource, isFresh = false): void {
    const next = new Map<Entity, Placement>();
    let stillChanged = false;
    for (const traced of source.models()) {
      const previous = this.placements.get(traced.key);
      const placement = this.place(traced, previous);
      if (!placement) continue;
      next.set(traced.key, placement);
      stillChanged ||= placement !== previous && !(previous?.isMoving && placement.isMoving);
    }
    for (const [key, { isMoving }] of this.placements) stillChanged ||= !isMoving && !next.has(key);
    const hadMoving = [...this.placements.values()].some(({ isMoving }) => isMoving);
    this.placements = next;

    const instancesOf = (moving: boolean): PlacedInstance[] =>
      [...next.values()]
        .filter(({ isMoving }) => isMoving === moving)
        .flatMap(({ instances }) => instances)
        .filter(isPlaceable);
    if (stillChanged) this.topLevel.setStill(instancesOf(false));
    const moving = instancesOf(true);
    if (moving.length > 0 || hadMoving) this.topLevel.setMoving(moving, isFresh);
  }

  /** 由底层树的根和三角形认出打中的是谁，写日志用。 */
  describe(root: number, triangle: number): string {
    for (const [model, variants] of this.geometries) {
      for (const { geometry } of variants.values()) {
        const part = geometry?.parts.find((candidate) => candidate.root === root);
        if (!geometry || !part) continue;
        const slot = this.triangles.words[triangle * TRIANGLE_WORDS + MATERIAL_WORD] >>> 24;
        return `${model.name} 的 ${nameOf(part.anchor)}，材质 ${geometry.materials[slot]}`;
      }
    }
    return `认不出的几何 ${root}`;
  }

  /** 没变就原样返回上一帧的；几何还没建好时也先用上一帧的，新来的则没有。动过一次的以后都算会动，免得来回重建静止的大树。 */
  private place(traced: TracedModel, previous: Placement | undefined): Placement | undefined {
    const isSame =
      previous?.traced.model === traced.model &&
      previous.traced.surfaces === traced.surfaces &&
      !traced.pose &&
      !previous.traced.pose;
    if (isSame && mat4.equals(previous.world, traced.world)) return previous;
    const { geometry } = this.variantOf(traced);
    if (!geometry) return previous;
    const canReuse =
      previous?.isMoving && previous.geometry === geometry && previous.traced.surfaces === traced.surfaces;
    const placement = canReuse ? previous : this.allocate(traced, geometry, previous !== undefined);
    placement.traced = traced;
    placement.world.set(traced.world);
    const pose = traced.pose ?? geometry.restPose;
    geometry.parts.forEach(({ anchor, bounds }, i) => {
      const local = anchorMatrix(anchor, traced.model, pose);
      moveInstance(placement.instances[i], bounds, mat4.multiply(traced.world, local, scratch.world));
    });
    return placement;
  }

  /** 实例只填好不随位置变的部分。 */
  private allocate(traced: TracedModel, geometry: TracedGeometry, hasMoved: boolean): Placement {
    const materialBase = this.materialBaseOf(geometry.materials, traced.surfaces);
    return {
      traced,
      geometry,
      world: new Float32Array(16),
      isMoving: traced.pose !== undefined || hasMoved,
      instances: geometry.parts.map(({ root }) => {
        const record = new Uint32Array(INSTANCE_WORDS);
        record[12] = root;
        record[13] = materialBase;
        return { record, bounds: new Float32Array(6) };
      }),
    };
  }

  /** 第一次见到就开始建。放进总表的先后取决于谁先建完，只影响下标，不影响求交结果。 */
  private variantOf({ model, pose, surfaces }: TracedModel): Variant {
    const articulated = pose !== undefined;
    const key = [articulated, ...surfaces.keys()].join('\n');
    const variants = this.geometries.get(model) ?? new Map<string, Variant>();
    this.geometries.set(model, variants);
    const known = variants.get(key);
    if (known) return known;

    const options = {
      proxyError: this.options.proxyError,
      articulated,
      materials: new Set(surfaces.keys()),
    };
    const ready = this.build(model, options).then(({ parts, materials }) => {
      variant.geometry = {
        materials,
        parts: parts.map((part) => this.store(part)),
        restPose: restPose(model.nodes),
      };
    });
    const variant: Variant = { ready };
    variants.set(key, variant);
    return variant;
  }

  private store({ anchor, nodes, triangles, bounds }: BuiltPart): BottomLevel {
    const triangleBase = this.triangles.append(triangles) / TRIANGLE_WORDS;
    const root = this.nodes.length / NODE_WORDS;
    if (root < TOP_LEVEL_NODES) throw new Error('底层树不能占用顶层树的位置');
    this.nodes.append(relocateNodes(nodes, root, triangleBase));
    return { anchor, root, bounds };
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

/** 一帧要摆几百块，中间结果都写在这里，省得每块分配几个矩阵。 */
const scratch = { local: mat4.create(), world: mat4.create(), inverse: mat4.create() };
const IDENTITY = mat4.identity();

function anchorMatrix(anchor: Anchor, model: ModelAsset, pose: Float32Array): Mat4 {
  if (anchor.kind === 'model') return IDENTITY;
  if (anchor.kind === 'node') return matrixAt(pose, anchor.node);
  const { joints, inverseBindMatrices } = model.skins[anchor.skin];
  const inverseBind = matrixAt(inverseBindMatrices, anchor.joint);
  return mat4.multiply(matrixAt(pose, joints[anchor.joint]), inverseBind, scratch.local);
}

function nameOf(anchor: Anchor): string {
  if (anchor.kind === 'model') return '整件';
  return anchor.kind === 'node' ? `节点 ${anchor.node}` : `骨头 ${anchor.joint}`;
}

function matrixAt(matrices: Float32Array, index: number): Mat4 {
  return matrices.subarray(index * 16, index * 16 + 16);
}

function moveInstance({ record, bounds }: PlacedInstance, local: Float32Array, matrix: Mat4): void {
  const rows = new Float32Array(record.buffer);
  const inverse = mat4.inverse(matrix, scratch.inverse);
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 4; column++) rows[row * 4 + column] = inverse[column * 4 + row];
  }
  writeWorldBounds(bounds, local, matrix);
}

/** 摆坏了的不进光追，等它好了再放回来：光线和它求交会得出坏值，再经探针反复弹开。 */
function isPlaceable({ record, bounds }: PlacedInstance): boolean {
  const rows = new Float32Array(record.buffer, 0, 12);
  return isInWorld(bounds) && rows.every(Number.isFinite);
}

/** 盒子变换后的外包盒。稍微放大，抵消逆矩阵和单精度的舍入。 */
function writeWorldBounds(bounds: Float32Array, local: Float32Array, matrix: Mat4): void {
  for (let axis = 0; axis < 3; axis++) {
    let low = matrix[12 + axis];
    let high = low;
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
}

function packSurface({ albedo, emissive, emissiveIsLit }: TracedSurface): Uint32Array {
  const values = new Float32Array([...albedo, emissiveIsLit ? 0 : 1, ...emissive, 0]);
  return new Uint32Array(values.buffer);
}
