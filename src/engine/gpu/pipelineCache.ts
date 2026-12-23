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

/** 按内容缓存管线和绑定组布局；着色器热更新后整体重建。 */
export class PipelineCache {
  readonly frameLayout: GPUBindGroupLayout;
  private readonly device: GPUDevice;
  private readonly shaders: ShaderLibrary;
  private readonly layouts = new Map<string, GPUBindGroupLayout>();
  private readonly computePipelines = new Map<string, BoundPipeline<GPUComputePipeline>>();
  private readonly rasterPipelines = new Map<string, BoundPipeline<GPURenderPipeline>>();

  constructor(device: GPUDevice, shaders: ShaderLibrary) {
    this.device = device;
    this.shaders = shaders;
    const frame = shaders.program({ path: 'engine/shaders/frame.wgsl' });
    this.frameLayout = this.groupLayout(layoutEntries(frame.reflection.bindings, BindGroup.frame, false));
    shaders.onReload(() => {
      this.computePipelines.clear();
      this.rasterPipelines.clear();
    });
  }

  compute(shader: ShaderRef): BoundPipeline<GPUComputePipeline> {
    const key = shaderKey(shader);
    const known = this.computePipelines.get(key);
    if (known) return known;
    const program = this.shaders.program(shader);
    const groupLayouts = this.groupLayouts(program, true);
    const pipeline = this.device.createComputePipeline({
      label: shader.path,
      layout: this.pipelineLayout(program, groupLayouts),
      compute: { module: program.module },
    });
    const bound = { pipeline, program, groupLayouts };
    this.computePipelines.set(key, bound);
    return bound;
  }

  raster(desc: RasterPipelineDesc, targets: TargetFormats): BoundPipeline<GPURenderPipeline> {
    const { shader, ...state } = desc;
    const key = `${shaderKey(shader)}|${JSON.stringify(state)}|${targets.color.join()}|${targets.depth}`;
    const known = this.rasterPipelines.get(key);
    if (known) return known;
    const program = this.shaders.program(shader);
    const groupLayouts = this.groupLayouts(program, false);
    const pipeline = this.device.createRenderPipeline({
      label: shader.path,
      layout: this.pipelineLayout(program, groupLayouts),
      vertex: { module: program.module, entryPoint: desc.vertex, buffers: [...(desc.buffers ?? [])] },
      fragment:
        desc.fragment === null
          ? undefined
          : {
              module: program.module,
              entryPoint: desc.fragment,
              targets: targets.color.map((format) => ({ format, blend: desc.blend })),
            },
      primitive: { topology: desc.topology ?? 'triangle-list', cullMode: desc.cull ?? 'none' },
      depthStencil: targets.depth && depthStencilState(targets.depth, desc.depth ?? {}),
    });
    const bound = { pipeline, program, groupLayouts };
    this.rasterPipelines.set(key, bound);
    return bound;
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
