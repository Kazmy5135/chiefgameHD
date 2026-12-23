import { loadOnce } from '../core/loadOnce.ts';
import { BindGroup, layoutEntries } from './bindLayout.ts';
import type { ShaderRef } from './preprocess.ts';
import { shaderKey } from './preprocess.ts';
import type { Program, ShaderLibrary } from './shaderLibrary.ts';

/** 光栅管线的描述。没写的项取最常见的值。 */
export interface RasterPipelineDesc {
  readonly shader: ShaderRef;
  readonly vertex?: string;
  /** 设为 null 表示只写深度，没有片元阶段。 */
  readonly fragment?: string | null;
  readonly buffers?: readonly GPUVertexBufferLayout[];
  readonly blend?: GPUBlendState;
  readonly depth?: DepthState;
  readonly cull?: GPUCullMode;
  readonly topology?: GPUPrimitiveTopology;
}

export interface DepthState {
  readonly compare?: GPUCompareFunction;
  readonly write?: boolean;
  readonly bias?: number;
  readonly slopeBias?: number;
}

/** 渲染目标的格式，由渲染图按 pass 的附件填。 */
export interface TargetFormats {
  readonly color: readonly GPUTextureFormat[];
  readonly depth: GPUTextureFormat | undefined;
}

export interface BoundPipeline<T extends GPUComputePipeline | GPURenderPipeline> {
  readonly pipeline: T;
  readonly program: Program;
  readonly groupLayouts: readonly GPUBindGroupLayout[];
}

/** 一类管线：编好的，和正在后台编的。 */
class PipelineStore<T extends GPUComputePipeline | GPURenderPipeline> {
  readonly ready = new Map<string, BoundPipeline<T>>();
  readonly building = new Map<string, Promise<void>>();
}

/** 按内容缓存管线和绑定组布局；着色器热更新后整体重建。 */
export class PipelineCache {
  readonly frameLayout: GPUBindGroupLayout;
  private readonly device: GPUDevice;
  private readonly shaders: ShaderLibrary;
  private readonly layouts = new Map<string, GPUBindGroupLayout>();
  private computePipelines = new PipelineStore<GPUComputePipeline>();
  private rasterPipelines = new PipelineStore<GPURenderPipeline>();
  /** 描述对象 → 画到什么格式 → 管线。key 有几百个字，每帧每种材质都拼一遍、查一遍太慢。 */
  private known = new WeakMap<RasterPipelineDesc, Map<string, BoundPipeline<GPURenderPipeline>>>();
  private readonly rehearsed = new Set<string>();

  constructor(device: GPUDevice, shaders: ShaderLibrary) {
    this.device = device;
    this.shaders = shaders;
    const frame = shaders.program({ path: 'engine/shaders/frame.wgsl' });
    this.frameLayout = this.groupLayout(layoutEntries(frame.reflection.bindings, BindGroup.frame, false));
    shaders.onReload(() => {
      // 换掉整个对象，还在后台编的旧管线编好了也进不来
      this.computePipelines = new PipelineStore();
      this.rasterPipelines = new PipelineStore();
      this.known = new WeakMap();
      this.rehearsed.clear();
    });
  }

  /** 没编过就当场编，会卡住页面；玩的时候先用 prepareCompute 编好。 */
  compute(shader: ShaderRef): BoundPipeline<GPUComputePipeline> {
    const { ready } = this.computePipelines;
    const key = shaderKey(shader);
    const known = ready.get(key);
    if (known) return known;
    const { program, groupLayouts } = this.program(shader, true);
    const pipeline = this.device.createComputePipeline(this.describeCompute(program, groupLayouts));
    const bound = { pipeline, program, groupLayouts };
    ready.set(key, bound);
    return bound;
  }

  raster(desc: RasterPipelineDesc, targets: TargetFormats): BoundPipeline<GPURenderPipeline> {
    let byTargets = this.known.get(desc);
    if (!byTargets) this.known.set(desc, (byTargets = new Map()));
    const formats = targetsKey(targets);
    let bound = byTargets.get(formats);
    if (!bound) byTargets.set(formats, (bound = this.findRaster(desc, targets)));
    return bound;
  }

  private findRaster(desc: RasterPipelineDesc, targets: TargetFormats): BoundPipeline<GPURenderPipeline> {
    const { ready } = this.rasterPipelines;
    const key = rasterKey(desc, targets);
    const known = ready.get(key);
    if (known) return known;
    const { program, groupLayouts } = this.program(desc.shader, false);
    const pipeline = this.device.createRenderPipeline(
      this.describeRaster(program, groupLayouts, desc, targets),
    );
    const bound = { pipeline, program, groupLayouts };
    ready.set(key, bound);
    return bound;
  }

  /** 在后台编，编好时完成；页面照常响应，几条一起编也快得多。 */
  prepareCompute(shader: ShaderRef): Promise<void> {
    const store = this.computePipelines;
    return prepare(store, shaderKey(shader), async () => {
      const { program, groupLayouts } = this.program(shader, true);
      const desc = this.describeCompute(program, groupLayouts);
      return { pipeline: await this.device.createComputePipelineAsync(desc), program, groupLayouts };
    });
  }

  prepareRaster(desc: RasterPipelineDesc, targets: TargetFormats): Promise<void> {
    const store = this.rasterPipelines;
    return prepare(store, rasterKey(desc, targets), async () => {
      const { program, groupLayouts } = this.program(desc.shader, false);
      const described = this.describeRaster(program, groupLayouts, desc, targets);
      return { pipeline: await this.device.createRenderPipelineAsync(described), program, groupLayouts };
    });
  }

  /** 同一个 key 只彩排一次。 */
  async rehearse(key: string, collect: () => Promise<unknown>): Promise<void> {
    if (this.rehearsed.has(key)) return;
    await collect();
    this.rehearsed.add(key);
  }

  /** 着色器和它各组的布局，不用等管线编好。 */
  program(shader: ShaderRef, isCompute: boolean): { program: Program; groupLayouts: GPUBindGroupLayout[] } {
    const program = this.shaders.program(shader);
    return { program, groupLayouts: this.groupLayouts(program, isCompute) };
  }

  /** 内容相同的布局返回同一个对象，不同材质的管线因此能共用 pass 组。 */
  groupLayout(entries: GPUBindGroupLayoutEntry[]): GPUBindGroupLayout {
    const key = JSON.stringify(entries);
    let layout = this.layouts.get(key);
    if (!layout) {
      layout = this.device.createBindGroupLayout({ entries });
      this.layouts.set(key, layout);
    }
    return layout;
  }

  private describeCompute(
    program: Program,
    layouts: readonly GPUBindGroupLayout[],
  ): GPUComputePipelineDescriptor {
    const layout = this.pipelineLayout(program, layouts);
    return { label: program.ref.path, layout, compute: { module: program.module } };
  }

  private describeRaster(
    program: Program,
    layouts: readonly GPUBindGroupLayout[],
    desc: RasterPipelineDesc,
    targets: TargetFormats,
  ): GPURenderPipelineDescriptor {
    const { module } = program;
    const colors = targets.color.map((format) => ({ format, blend: desc.blend }));
    return {
      label: program.ref.path,
      layout: this.pipelineLayout(program, layouts),
      vertex: { module, entryPoint: desc.vertex, buffers: [...(desc.buffers ?? [])] },
      fragment: desc.fragment === null ? undefined : { module, entryPoint: desc.fragment, targets: colors },
      primitive: { topology: desc.topology ?? 'triangle-list', cullMode: desc.cull ?? 'none' },
      depthStencil: targets.depth && depthStencilState(targets.depth, desc.depth ?? {}),
    };
  }

  /** 着色器没用到的组留空，画之前就不必绑：加载时跑的 pass（生成 mip）还没有 frame 组。 */
  private pipelineLayout(program: Program, layouts: readonly GPUBindGroupLayout[]): GPUPipelineLayout {
    const used = new Set(program.reflection.bindings.map(({ group }) => group));
    return this.device.createPipelineLayout({
      bindGroupLayouts: layouts.map((layout, group) => (used.has(group) ? layout : null)),
    });
  }

  private groupLayouts(program: Program, isCompute: boolean): GPUBindGroupLayout[] {
    const { bindings } = program.reflection;
    const last = Math.max(0, ...bindings.map((binding) => binding.group));
    return Array.from({ length: last + 1 }, (_, group) =>
      group === BindGroup.frame
        ? this.frameLayout
        : this.groupLayout(layoutEntries(bindings, group, isCompute)),
    );
  }
}

/** 同一个描述对象只拼一次。 */
const descKeys = new WeakMap<RasterPipelineDesc, string>();

function rasterKey(desc: RasterPipelineDesc, targets: TargetFormats): string {
  let key = descKeys.get(desc);
  if (key === undefined) {
    const { shader, ...state } = desc;
    key = `${shaderKey(shader)}|${JSON.stringify(state)}`;
    descKeys.set(desc, key);
  }
  return `${key}|${targetsKey(targets)}`;
}

function targetsKey({ color, depth }: TargetFormats): string {
  return `${color.join()}|${depth}`;
}

function prepare<T extends GPUComputePipeline | GPURenderPipeline>(
  { ready, building }: PipelineStore<T>,
  key: string,
  build: () => Promise<BoundPipeline<T>>,
): Promise<void> {
  if (ready.has(key)) return Promise.resolve();
  return loadOnce(building, key, async () => {
    ready.set(key, await build());
    building.delete(key);
  });
}

/** 深度反向：近处 1、远处 0，所以默认比较是 greater-equal。 */
function depthStencilState(format: GPUTextureFormat, depth: DepthState): GPUDepthStencilState {
  return {
    format,
    depthCompare: depth.compare ?? 'greater-equal',
    depthWriteEnabled: depth.write ?? true,
    depthBias: depth.bias ?? 0,
    depthBiasSlopeScale: depth.slopeBias ?? 0,
  };
}
