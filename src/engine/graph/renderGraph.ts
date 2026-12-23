import { BindGroup } from '../gpu/bindLayout.ts';
import type { GpuTimer } from '../gpu/gpuTimer.ts';
import type { BoundPipeline, PipelineCache, RasterPipelineDesc } from '../gpu/pipelineCache.ts';
import type { Program, ShaderLibrary } from '../gpu/shaderLibrary.ts';
import type { UniformArena } from '../gpu/uniformArena.ts';
import { asView, colorAttachment, depthAttachment, formatOf } from './attachments.ts';
import { toBindingResource } from './bindingResolver.ts';
import type { HistoryTextures, HistoryStore } from './historyStore.ts';
import type {
  Bindings,
  BindingValue,
  ColorTarget,
  ComputeBatch,
  ComputePass,
  DepthTarget,
  DispatchSize,
  FullscreenPass,
  RasterPass,
} from './passTypes.ts';
import type { ResourcePool } from './resourcePool.ts';
import {
  GraphBuffer,
  GraphTexture,
  GraphTextureView,
  resolveDesc,
  type GraphResource,
  type TextureDesc,
} from './resources.ts';
import { schedule, type PassAccess } from './schedule.ts';

/** 跨帧存在、由渲染图使用的服务。 */
export interface GraphServices {
  readonly device: GPUDevice;
  readonly shaders: ShaderLibrary;
  readonly pipelines: PipelineCache;
  readonly pool: ResourcePool;
  readonly history: HistoryStore;
  readonly uniforms: UniformArena;
  readonly timer: GpuTimer;
}

interface RecordedPass extends PassAccess {
  readonly reads: Set<GraphResource>;
  readonly writes: Set<GraphResource>;
  hasSideEffect: boolean;
  /** 让用到的管线在后台编好。 */
  prepare(): Promise<unknown>;
  execute(encoder: GPUCommandEncoder): void;
}

/** 彩排时交给 draw 的编码器：什么命令都收，什么都不做。 */
const IDLE_ENCODER = new Proxy({} as GPURenderPassEncoder, { get: () => () => undefined });

/**
 * 一帧的渲染图。每帧新建一个，按顺序登记 pass，最后 `execute`。
 * 谁读谁写由着色器的绑定声明推出来，不用手写；没人用的 pass 自动跳过，临时纹理自动复用。
 */
export class RenderGraph {
  readonly width: number;
  readonly height: number;
  /**
   * 按 WGSL 变量名共享的资源（`gDepth`、`sunShadowMap`……）。
   * 任何着色器声明了同名变量就会自动绑上；清单见 docs/ARCHITECTURE.md「共享资源」。
   */
  readonly shared: Record<string, BindingValue> = {};
  private readonly services: GraphServices;
  private readonly frameGroup: GPUBindGroup;
  private readonly passes: RecordedPass[] = [];
  private readonly textures = new Map<string, GraphTexture>();

  constructor(services: GraphServices, frameGroup: GPUBindGroup, width: number, height: number) {
    this.services = services;
    this.frameGroup = frameGroup;
    this.width = width;
    this.height = height;
  }

  /** 另开一张图，共享资源照抄。登记进去的 pass 只用 prepareAll 彩排，不执行。 */
  fork(): RenderGraph {
    const copy = new RenderGraph(this.services, this.frameGroup, this.width, this.height);
    Object.assign(copy.shared, this.shared);
    return copy;
  }

  /** 声明一张只在本帧有效的纹理。名字用于调试面板，同一帧内不能重复。 */
  texture(name: string, desc: TextureDesc): GraphTexture {
    return this.register(new GraphTexture(name, resolveDesc(desc, this.width, this.height)));
  }

  buffer(name: string, size: number): GraphBuffer {
    return new GraphBuffer(name, size);
  }

  /** 引入图外的纹理：画布、常驻贴图。写它的 pass 不会被剔除。 */
  external(name: string, texture: GPUTexture): GraphTexture {
    const desc = {
      format: texture.format,
      width: texture.width,
      height: texture.height,
      layers: texture.depthOrArrayLayers,
      dimension: texture.dimension === '3d' ? ('3d' as const) : ('2d' as const),
      mips: texture.mipLevelCount,
    };
    return this.register(new GraphTexture(name, desc, texture));
  }

  /** 跨帧保留的一对纹理：写 current，读 previous，帧末自动对调。valid 为假时 previous 没有内容。 */
  history(name: string, desc: TextureDesc): HistoryTextures {
    const pair = this.services.history.acquire(name, resolveDesc(desc, this.width, this.height));
    return {
      current: this.external(name, pair.current),
      previous: this.external(`${name}.previous`, pair.previous),
      valid: pair.valid,
    };
  }

  /** 供调试面板按名字查看。 */
  find(name: string): GraphTexture | undefined {
    return this.textures.get(name);
  }

  get textureNames(): string[] {
    return [...this.textures.keys()];
  }

  compute(pass: ComputePass): void {
    const { shaders, pipelines, timer } = this.services;
    const program = shaders.program(pass.shader);
    const values = this.collect(pass.name, program, pass.bindings);
    const record = this.record(pass.name, program, values);
    if ('indirect' in pass.dispatch && pass.dispatch.indirect instanceof GraphBuffer) {
      record.reads.add(pass.dispatch.indirect);
    }
    record.prepare = () => pipelines.prepareCompute(pass.shader);
    record.execute = (commands) => {
      const bound = pipelines.compute(pass.shader);
      const encoder = commands.beginComputePass({ label: pass.name, timestampWrites: timer.next(pass.name) });
      encoder.setPipeline(bound.pipeline);
      encoder.setBindGroup(BindGroup.frame, pass.frameGroup ?? this.frameGroup);
      const group = this.createPassGroup(bound, values);
      if (group) encoder.setBindGroup(BindGroup.pass, group);
      dispatch(encoder, program, pass.dispatch);
      encoder.end();
    };
  }

  computeBatch(pass: ComputeBatch): void {
    const { shaders, pipelines, timer } = this.services;
    const record = this.record(pass.name, shaders.program(pass.shader), {});
    record.prepare = () => pipelines.prepareCompute(pass.shader);
    record.execute = (commands) => {
      const bound = pipelines.compute(pass.shader);
      const encoder = commands.beginComputePass({ label: pass.name, timestampWrites: timer.next(pass.name) });
      encoder.setPipeline(bound.pipeline);
      encoder.setBindGroup(BindGroup.frame, pass.frameGroup ?? this.frameGroup);
      pass.dispatch({
        encoder,
        layout: bound.groupLayouts[BindGroup.pass],
        createGroup: (bindings) => this.createPassGroup(bound, bindings)!,
      });
      encoder.end();
    };
  }

  /** 用一个大三角形铺满目标。着色器里 include `engine/shaders/fullscreen.wgsl` 并写自己的片元入口。 */
  fullscreen(pass: FullscreenPass): void {
    const { shader, blend, ...rest } = pass;
    this.raster({
      ...rest,
      shader,
      draw: (context) => {
        context.setPipeline({ shader, blend });
        context.encoder.draw(3);
      },
    });
  }

  raster(pass: RasterPass): void {
    const { shaders, pipelines, timer } = this.services;
    const program = shaders.program(pass.shader);
    const values = this.collect(pass.name, program, pass.bindings);
    const record = this.record(pass.name, program, values);
    const attachments: (ColorTarget | DepthTarget)[] = pass.depth
      ? [...pass.color, pass.depth]
      : [...pass.color];
    for (const attachment of attachments) {
      const { texture } = asView(attachment.target);
      if (attachment.clear === undefined) record.reads.add(texture);
      if (!('readOnly' in attachment && attachment.readOnly)) record.writes.add(texture);
    }
    const targets = {
      color: pass.color.map(({ target }) => formatOf(target)),
      depth: pass.depth && formatOf(pass.depth.target),
    };
    const key = [pass.name, program.key, ...targets.color, targets.depth].join('|');
    record.prepare = () =>
      pipelines.rehearse(key, () => {
        const building: Promise<void>[] = [];
        pass.draw({
          encoder: IDLE_ENCODER,
          isRehearsal: true,
          targets,
          setPipeline: (desc) => {
            building.push(pipelines.prepareRaster(desc, targets));
            return pipelines.program(desc.shader, false);
          },
        });
        return Promise.all(building);
      });
    record.execute = (commands) => {
      const encoder = commands.beginRenderPass({
        label: pass.name,
        colorAttachments: pass.color.map(colorAttachment),
        depthStencilAttachment: pass.depth && depthAttachment(pass.depth),
        timestampWrites: timer.next(pass.name),
      });
      encoder.setBindGroup(BindGroup.frame, pass.frameGroup ?? this.frameGroup);
      const known = new Map<RasterPipelineDesc, BoundPipeline<GPURenderPipeline>>();
      const groups = new Map<BoundPipeline<GPURenderPipeline>, GPUBindGroup | undefined>();
      let current: BoundPipeline<GPURenderPipeline> | undefined;
      pass.draw({
        encoder,
        isRehearsal: false,
        targets,
        setPipeline: (desc) => {
          const bound = known.get(desc) ?? pipelines.raster(desc, targets);
          if (bound === current) return bound;
          known.set(desc, bound);
          current = bound;
          if (!groups.has(bound)) groups.set(bound, this.createPassGroup(bound, values));
          const group = groups.get(bound);
          encoder.setPipeline(bound.pipeline);
          if (group) encoder.setBindGroup(BindGroup.pass, group);
          return bound;
        },
      });
      encoder.end();
    };
  }

  /** 复制一份当前内容，用于一边读一边写（水面折射、柔和粒子）。 */
  copy(name: string, source: GraphTexture): GraphTexture {
    const copy = this.register(new GraphTexture(name, { ...source.desc, mips: 1 }));
    this.passes.push({
      name,
      reads: new Set([source]),
      writes: new Set([copy]),
      hasSideEffect: false,
      prepare: () => Promise.resolve(),
      execute: (encoder) =>
        encoder.copyTextureToTexture({ texture: source.gpu! }, { texture: copy.gpu! }, [
          copy.width,
          copy.height,
          copy.desc.layers,
        ]),
    });
    return copy;
  }

  /** 彩排：不碰显卡地走一遍，把 execute 要用的管线都在后台编好。以前排过的 pass 跳过，所以每帧都能调。 */
  async prepare(): Promise<void> {
    await Promise.all(schedule(this.passes).passes.map((pass) => pass.prepare()));
  }

  /** 同 prepare，没人用的 pass 也算上。 */
  async prepareAll(): Promise<void> {
    await Promise.all(this.passes.map((pass) => pass.prepare()));
  }

  /** 剔除、分配、录制全部 pass。 */
  execute(encoder: GPUCommandEncoder): void {
    const { pool } = this.services;
    const { passes, lifetimes } = schedule(this.passes);
    const starting = passes.map((): GraphResource[] => []);
    const ending = passes.map((): GraphResource[] => []);
    for (const [resource, { first, last }] of lifetimes) {
      starting[first].push(resource);
      ending[last].push(resource);
    }
    passes.forEach((pass, index) => {
      for (const resource of starting[index]) allocate(resource, pool);
      pass.execute(encoder);
      for (const resource of ending[index]) release(resource, pool);
    });
  }

  private register(texture: GraphTexture): GraphTexture {
    if (this.textures.has(texture.name)) throw new Error(`这一帧里已经有纹理叫 ${texture.name}`);
    this.textures.set(texture.name, texture);
    return texture;
  }

  /** 找齐着色器 pass 组里声明的每个变量。登记时就定下来，之后改 shared 不影响这个 pass。 */
  private collect(pass: string, program: Program, bindings: Bindings = {}): Bindings {
    const values: Record<string, BindingValue> = {};
    for (const { group, name } of program.reflection.bindings) {
      if (group !== BindGroup.pass) continue;
      const value = bindings[name] ?? this.shared[name];
      if (value === undefined) throw new Error(`pass「${pass}」没有给 ${name}，共享资源里也没有`);
      values[name] = value;
    }
    for (const name of Object.keys(bindings)) {
      if (!(name in values)) throw new Error(`pass「${pass}」给了 ${name}，但着色器里没有这个变量`);
    }
    return values;
  }

  private record(name: string, program: Program, values: Bindings): RecordedPass {
    const record: RecordedPass = {
      name,
      reads: new Set(),
      writes: new Set(),
      hasSideEffect: false,
      prepare: () => Promise.resolve(),
      execute: () => undefined,
    };
    for (const binding of program.reflection.bindings) {
      if (binding.group !== BindGroup.pass) continue;
      const value = values[binding.name];
      const isWrite = binding.access !== 'read';
      const resource = value instanceof GraphTextureView ? value.texture : value;
      if (resource instanceof GraphTexture || resource instanceof GraphBuffer) {
        if (isWrite) record.writes.add(resource);
        if (binding.access === 'read' || binding.type.includes('read_write')) record.reads.add(resource);
      } else if (isWrite) {
        record.hasSideEffect = true;
      }
    }
    this.passes.push(record);
    return record;
  }

  private createPassGroup(
    { program, groupLayouts }: BoundPipeline<GPUComputePipeline | GPURenderPipeline>,
    values: Bindings,
  ): GPUBindGroup | undefined {
    const layout = groupLayouts[BindGroup.pass];
    if (!layout) return undefined;
    const entries = program.reflection.bindings
      .filter((binding) => binding.group === BindGroup.pass)
      .map((binding) => {
        const value = values[binding.name];
        if (value === undefined)
          throw new Error(`${program.key} 用到的 ${binding.name} 不在这个 pass 的声明里`);
        return {
          binding: binding.binding,
          resource: toBindingResource(binding, value, program, this.services.uniforms),
        };
      });
    return this.services.device.createBindGroup({ layout, entries });
  }
}

function dispatch(encoder: GPUComputePassEncoder, program: Program, size: DispatchSize): void {
  if ('groups' in size) {
    encoder.dispatchWorkgroups(...size.groups);
    return;
  }
  if ('indirect' in size) {
    const buffer = size.indirect instanceof GraphBuffer ? size.indirect.gpu! : size.indirect;
    encoder.dispatchWorkgroupsIndirect(buffer, size.offset ?? 0);
    return;
  }
  const { texture, mip } = asView(size.over);
  const entry = [...program.reflection.entries.values()].find(({ stage }) => stage === 'compute');
  const [x, y, z] = entry?.workgroupSize ?? [1, 1, 1];
  const { desc } = texture;
  encoder.dispatchWorkgroups(
    Math.ceil(Math.max(1, desc.width >> mip) / x),
    Math.ceil(Math.max(1, desc.height >> mip) / y),
    desc.dimension === '3d' ? Math.ceil(desc.layers / z) : 1,
  );
}

/** 临时纹理一律带齐用途，这样不同 pass 之间更容易复用同一块。 */
export function usageFor(format: GPUTextureFormat, dimension: '2d' | '3d'): GPUTextureUsageFlags {
  const common = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST;
  const attachment = dimension === '2d' ? GPUTextureUsage.RENDER_ATTACHMENT : 0;
  const isStorable = !format.startsWith('depth') && !format.endsWith('-srgb');
  return common | attachment | (isStorable ? GPUTextureUsage.STORAGE_BINDING : 0);
}

function allocate(resource: GraphResource, pool: ResourcePool): void {
  if (resource instanceof GraphBuffer) resource.gpu = pool.acquireBuffer(resource.size);
  else if (!resource.external) {
    resource.gpu = pool.acquireTexture(
      resource.desc,
      usageFor(resource.desc.format, resource.desc.dimension),
    );
  }
}

function release(resource: GraphResource, pool: ResourcePool): void {
  if (resource instanceof GraphBuffer) pool.releaseBuffer(resource.size, resource.gpu!);
  else if (!resource.external) {
    const { format, dimension } = resource.desc;
    pool.releaseTexture(resource.desc, usageFor(format, dimension), resource.gpu!);
  }
}
