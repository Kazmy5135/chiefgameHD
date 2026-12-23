import { BindGroup } from '../gpu/bindLayout.ts';
import type { PipelineCache, RasterPipelineDesc, TargetFormats } from '../gpu/pipelineCache.ts';
import type { ShaderRef } from '../gpu/preprocess.ts';
import type { RasterContext } from '../graph/index.ts';
import type { Entity, World } from '../ecs/world.ts';
import { DrawState } from './drawState.ts';
import type { SceneDrawer, SceneDrawOptions, ScenePass } from './feature.ts';
import { InstanceExtractor, type Batch, type InstanceList } from './instances.ts';
import type { Material } from './materials/materialLibrary.ts';
import { STANDARD_MODEL } from './materials/materialModels.ts';
import { DEPTH_VERTEX_LAYOUT, MESH_VERTEX_LAYOUT } from './meshBuffers.ts';
import type { RenderPrimitive } from './renderPrimitive.ts';
import { castsShadow, stillCasters } from './shadowCasters.ts';
import { isInTheWay, type View } from './view.ts';

const SHADERS: Readonly<Record<ScenePass, string>> = {
  depth: 'engine/render/shaders/mesh_depth.wgsl',
  gbuffer: 'engine/render/shaders/mesh_gbuffer.wgsl',
  forward: 'engine/render/shaders/mesh_forward.wgsl',
};

interface SceneUse {
  readonly pass: ScenePass;
  readonly isTransparent: boolean;
  readonly targets: TargetFormats;
}

/** 还没提取过场景。 */
const NOTHING: InstanceList = {
  batches: [],
  data: new Float32Array(),
  bounds: new Float32Array(),
  entities: [],
  moving: [],
  still: [],
};

/** 编完一种透掉的管线歇这么久再编下一种，毫秒。 */
const CLEARING_PAUSE = 50;

/** 一帧里所有视角加起来最多能画多少个实例。 */
const MAX_VISIBLE = 1 << 18;
/** 透明的只有灯罩玻璃这样的小件要透掉，包围球不到这么大，米；水面那样的大片照常画。 */
const SMALL_GLASS = 0.6;

const PREMULTIPLIED: GPUBlendState = {
  color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
};

/** 把场景网格按视角剔除、合批，画进任意光栅 pass。 */
export class SceneRenderer implements SceneDrawer {
  /** 着色器里需要、但和材质无关的 define。 */
  private readonly defines: Readonly<Record<string, number>>;
  private readonly device: GPUDevice;
  private readonly cache: PipelineCache;
  private readonly visible = new Uint32Array(MAX_VISIBLE);
  private readonly visibleBuffer: GPUBuffer;
  private visibleCount = 0;
  private readonly extractor = new InstanceExtractor();
  private list: InstanceList = NOTHING;
  /** list 里的批次按用途分好，各个视角直接取。 */
  private sorted = sortByUse(NOTHING.batches);
  private version = 0;
  private instanceBuffer: GPUBuffer | undefined;
  /** 画过哪几类 pass、各画到什么格式上；新材质据此提前编管线。 */
  private readonly uses = new Map<string, SceneUse>();
  /** 每帧每个物体都要，同一种材质只描述一次。 */
  private readonly pipelines = new WeakMap<Material, Partial<Record<ScenePass, RasterPipelineDesc>>>();
  /** 挡在人前面时换上的管线，编好了才放进来；之前照常画。 */
  private readonly seeThrough = new WeakMap<Material, RasterPipelineDesc>();
  private readonly uncleared = new Set<Material>();
  private clearing: Promise<void> | undefined;
  /** 标题出来以前不编，不占载入的时间。 */
  private isPastTitle = false;
  /** 只写深度、材质又不起作用时，都用同一条管线。 */
  private readonly plainDepth: RasterPipelineDesc;
  private readonly drawGroups = new Map<GPUBindGroupLayout, GPUBindGroup>();

  constructor(device: GPUDevice, pipelines: PipelineCache, shadowSamples: number) {
    this.device = device;
    this.cache = pipelines;
    this.defines = { SHADOW_SAMPLES: shadowSamples };
    this.plainDepth = {
      shader: this.shaderFor('depth'),
      vertex: 'vertexMain',
      fragment: null,
      buffers: DEPTH_VERTEX_LAYOUT,
      depth: { write: true },
    };
    this.visibleBuffer = device.createBuffer({
      label: 'visible instances',
      size: this.visible.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
  }

  /** 每帧录制前调用。 */
  prepare(world: World): void {
    this.visibleCount = 0;
    this.drawGroups.clear();
    const { still, batches } = this.list;
    this.list = this.extractor.extract(world);
    if (this.list.batches !== batches) this.sorted = sortByUse(this.list.batches);
    if (!isSameList(still, this.list.still)) this.version++;
    const { byteLength } = this.list.data;
    if (byteLength > 0 && (this.instanceBuffer?.size ?? 0) < byteLength) {
      this.instanceBuffer?.destroy();
      this.instanceBuffer = this.device.createBuffer({
        label: 'instances',
        size: Math.ceil(byteLength * 1.5),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
    }
    if (this.instanceBuffer && byteLength > 0) {
      this.device.queue.writeBuffer(this.instanceBuffer, 0, this.list.data);
    }
  }

  /** 录制完、提交前调用。 */
  flush(): void {
    this.device.queue.writeBuffer(this.visibleBuffer, 0, this.visible, 0, this.visibleCount);
  }

  /** 换场景时调用。新旧场景的实体编号可能一样，要明确算作变了。 */
  reset(): void {
    this.version++;
  }

  get staticVersion(): number {
    return this.version;
  }

  get primitives(): RenderPrimitive[] {
    return this.list.batches.map(({ primitive }) => primitive);
  }

  shaderFor(pass: ScenePass): ShaderRef {
    const defines = { ...this.defines, SURFACE_MODEL: STANDARD_MODEL.shader, ALPHA_MASK: false };
    return { path: SHADERS[pass], defines };
  }

  /** 把新材质在各类 pass 里的管线先在后台编好。一帧都没画过时不知道有哪些 pass，直接返回。 */
  prepareMaterial(material: Material): Promise<unknown> {
    if (this.isPastTitle && !isBlended(material)) this.queueSeeThrough([material]);
    return Promise.all(
      [...this.uses.values()]
        .filter(({ isTransparent }) => isTransparent === isBlended(material))
        .map(({ pass, targets }) => this.cache.prepareRaster(this.pipelineFor(material, pass), targets)),
    );
  }

  /** 标题出来以后调：场上的材质挡住人时要换的管线先编好，之后来的怪和道具到了就排上。 */
  async prepareSeeThrough(): Promise<void> {
    this.isPastTitle = true;
    const { opaque, transparent } = this.sorted;
    const glass = transparent.filter(({ primitive }) => primitive.mesh.bounds[3] < SMALL_GLASS);
    this.queueSeeThrough([...glass, ...opaque].map(({ primitive }) => primitive.material));
    await this.clearing;
  }

  draw(context: RasterContext, options: SceneDrawOptions): void {
    const { encoder, setPipeline, targets, isRehearsal } = context;
    const { pass } = options;
    const isTransparent = options.set === 'transparent';
    this.uses.set(`${pass}|${isTransparent}|${targets.color.join()}|${targets.depth}`, {
      pass,
      targets,
      isTransparent,
    });
    if (!this.instanceBuffer) return;
    const batches = this.batchesFor(options);
    const state = new DrawState(encoder);
    for (const batch of batches) {
      const { mesh, material, skinned } = batch.primitive;
      const { positions, attributes, indices } = mesh.buffers;
      if (isRehearsal) {
        setPipeline(this.pipelineFor(material, pass));
        continue;
      }
      const range = this.cull(batch, options.view);
      if (range.count === 0) continue;
      const isBlocking = pass !== 'depth' && this.isBlocking(range, options.view, isTransparent);
      const cleared = isBlocking ? this.clearedPipeline(material) : undefined;
      const { groupLayouts } = setPipeline(cleared ?? this.pipelineFor(material, pass));
      state.setGroup(BindGroup.draw, this.drawGroup(groupLayouts[BindGroup.draw]));
      state.setVertices(0, skinned ? skinned.positions[skinned.current] : positions);
      if (pass !== 'depth' || material.shapesDepth) {
        state.setGroup(BindGroup.material, material.bindGroup);
        state.setVertices(1, skinned?.attributes ?? attributes);
        state.setVertices(2, skinned ? skinned.positions[1 - skinned.current] : positions);
        state.setVertices(3, positions);
        state.setVertices(4, attributes);
      }
      state.setIndices(indices);
      encoder.drawIndexed(mesh.indexCount, range.count, mesh.firstIndex, mesh.baseVertex, range.first);
    }
  }

  stillCasters({ frustum }: View): readonly unknown[] | undefined {
    return stillCasters(this.sorted.casters, this.list, frustum);
  }

  private batchesFor({ pass, set, view }: SceneDrawOptions): readonly Batch[] {
    if (pass === 'depth') return this.sorted.casters;
    if (set !== 'transparent') return this.sorted.opaque;
    return farToNear(this.sorted.transparent, this.list.bounds, view);
  }

  private cull(batch: Batch, { frustum }: View): { first: number; count: number } {
    const { bounds } = this.list;
    const first = this.visibleCount;
    for (let i = batch.first; i < batch.first + batch.count; i++) {
      if (frustum.intersectsAt(bounds, i * 4)) this.visible[this.visibleCount++] = i;
    }
    if (this.visibleCount > MAX_VISIBLE) throw new Error('可见实例超出 MAX_VISIBLE');
    return { first, count: this.visibleCount - first };
  }

  private isBlocking(range: { first: number; count: number }, view: View, isTransparent: boolean): boolean {
    if (!view.focus) return false;
    const { bounds } = this.list;
    const { first, count } = range;
    const limit = isTransparent ? SMALL_GLASS : Infinity;
    for (let i = first; i < first + count; i++) {
      const start = this.visible[i] * 4;
      if (bounds[start + 3] < limit && isInTheWay(view, bounds, start)) return true;
    }
    return false;
  }

  /** 编好了才有；没编好就排上，这一帧照常画。 */
  private clearedPipeline(material: Material): RasterPipelineDesc | undefined {
    const ready = this.seeThrough.get(material);
    if (!ready) this.queueSeeThrough([material]);
    return ready;
  }

  /** 在后台一种一种编：生成一个着色器模块要二十毫秒，几种挤在一帧会顿。 */
  private queueSeeThrough(materials: Iterable<Material>): void {
    for (const material of materials) {
      if (!this.seeThrough.has(material)) this.uncleared.add(material);
    }
    this.clearing ??= this.buildQueued().finally(() => (this.clearing = undefined));
  }

  private async buildQueued(): Promise<void> {
    for (const material of this.uncleared) {
      const use = [...this.uses.values()].find(({ pass, isTransparent }) =>
        isBlended(material) ? isTransparent : pass === 'gbuffer',
      );
      if (!use) return;
      const { shader, ...rest } = this.pipelineFor(material, use.pass);
      const desc = { ...rest, shader: { ...shader, defines: { ...shader.defines, SEE_THROUGH: true } } };
      await this.cache.prepareRaster(desc, use.targets);
      this.seeThrough.set(material, desc);
      this.uncleared.delete(material);
      await new Promise((done) => setTimeout(done, CLEARING_PAUSE));
    }
  }

  private pipelineFor(material: Material, pass: ScenePass): RasterPipelineDesc {
    let known = this.pipelines.get(material);
    if (!known) this.pipelines.set(material, (known = {}));
    return (known[pass] ??= this.describePipeline(material, pass));
  }

  private describePipeline(material: Material, pass: ScenePass): RasterPipelineDesc {
    const { config, defines, shapesDepth } = material;
    if (pass === 'depth' && !shapesDepth) return this.plainDepth;
    const isTransparent = isBlended(material);
    return {
      shader: { path: SHADERS[pass], defines: { ...this.defines, ...defines } },
      vertex: 'vertexMain',
      fragment: pass === 'depth' && config.alphaMode !== 'mask' ? null : 'fragmentMain',
      buffers: MESH_VERTEX_LAYOUT,
      // 阴影两面都画，薄铁皮才不会漏光
      cull: config.doubleSided || pass === 'depth' ? 'none' : 'back',
      blend: isTransparent ? PREMULTIPLIED : undefined,
      depth: { write: !isTransparent },
    };
  }

  private drawGroup(layout: GPUBindGroupLayout): GPUBindGroup {
    let group = this.drawGroups.get(layout);
    if (!group) {
      const buffers = [this.instanceBuffer!, this.visibleBuffer];
      const entries = buffers.map((buffer, binding) => ({ binding, resource: { buffer } }));
      group = this.device.createBindGroup({ layout, entries });
      this.drawGroups.set(layout, group);
    }
    return group;
  }
}

function isBlended({ config }: Material): boolean {
  return config.alphaMode === 'blend';
}

function isSameList(a: readonly Entity[], b: readonly Entity[]): boolean {
  return a.length === b.length && a.every((entity, i) => entity === b[i]);
}

interface SortedBatches {
  readonly casters: readonly Batch[];
  readonly opaque: readonly Batch[];
  readonly transparent: readonly Batch[];
}

function sortByUse(batches: readonly Batch[]): SortedBatches {
  return {
    casters: batches.filter(({ primitive }) => castsShadow(primitive)),
    opaque: batches.filter(({ primitive }) => !isBlended(primitive.material)),
    transparent: batches.filter(({ primitive }) => isBlended(primitive.material)),
  };
}

/** 整批按第一个实例的距离排，同一批里不再细排；互相穿插的半透明物请用不同的材质配置。 */
function farToNear(batches: readonly Batch[], bounds: Float32Array, { position }: View): Batch[] {
  const distance = ({ first }: Batch): number =>
    Math.hypot(
      bounds[first * 4] - position[0],
      bounds[first * 4 + 1] - position[1],
      bounds[first * 4 + 2] - position[2],
    );
  return [...batches].sort((a, b) => distance(b) - distance(a));
}
