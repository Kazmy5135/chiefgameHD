import type { RasterPipelineDesc, TargetFormats } from '../gpu/pipelineCache.ts';
import type { ShaderRef } from '../gpu/preprocess.ts';
import type { UniformValues } from '../gpu/structLayout.ts';
import type { GraphBuffer, GraphTexture, GraphTextureView } from './resources.ts';

/**
 * 能绑到着色器变量上的东西。普通对象表示 uniform 结构体，按成员名打包：
 *   bindings: { gDepth: depth, output: ao, params: { radius: 0.5 } }
 */
export type BindingValue =
  GraphTexture | GraphTextureView | GraphBuffer | GPUBuffer | GPUBufferBinding | GPUSampler | UniformValues;

/** 键是 WGSL 里 @group(1) 的变量名。没给出的名字到 `graph.shared` 里找。 */
export type Bindings = Readonly<Record<string, BindingValue>>;

interface PassBase {
  /** 出现在调试面板里，用「模块.步骤」的写法，如 `gi.trace`。 */
  readonly name: string;
  /** 换一个视角的 frame 组（阴影、平面反射），默认是主相机。 */
  readonly frameGroup?: GPUBindGroup;
}

export interface ComputePass extends PassBase {
  readonly shader: ShaderRef;
  readonly bindings?: Bindings;
  /** over：按纹理大小和着色器的 workgroup_size 算组数；groups：直接给组数。 */
  readonly dispatch: DispatchSize;
}

export type DispatchSize =
  | { readonly over: GraphTexture | GraphTextureView }
  | { readonly groups: readonly [number, number, number] }
  | { readonly indirect: GPUBuffer | GraphBuffer; readonly offset?: number };

/** 同一个着色器连着派发很多次，合成一个 pass：几百个网格各开一个 pass，光登记和录制就要好几毫秒。 */
export interface ComputeBatch extends PassBase {
  /** 它的 @group(1) 只能绑图外的缓冲，谁先谁后由调用者负责。 */
  readonly shader: ShaderRef;
  dispatch(context: ComputeBatchContext): void;
}

export interface ComputeBatchContext {
  readonly encoder: GPUComputePassEncoder;
  /** 重载着色器后会换。留着绑定组跨帧用时，换了就要重建。 */
  readonly layout: GPUBindGroupLayout;
  /** 按变量名建一个 pass 组。 */
  createGroup(bindings: Bindings): GPUBindGroup;
}

export interface ColorTarget {
  readonly target: GraphTexture | GraphTextureView;
  /** 给出则先清成这个颜色，否则接着原内容画。 */
  readonly clear?: GPUColor;
}

export interface DepthTarget {
  readonly target: GraphTexture | GraphTextureView;
  /** 反向深度清成 0。 */
  readonly clear?: number;
  /**
   * 只比较不写入。这时同一张图可以照常绑成 `gDepth` 采样，不用先复制；
   * 管线要配 `depth: { write: false }`。
   */
  readonly readOnly?: boolean;
}

export interface FullscreenPass extends PassBase {
  readonly shader: ShaderRef;
  readonly bindings?: Bindings;
  readonly color: readonly ColorTarget[];
  readonly blend?: GPUBlendState;
}

export interface RasterPass extends PassBase {
  /** 它的 @group(1) 声明决定这个 pass 读哪些资源；pass 里用到的管线只能读其中的。 */
  readonly shader: ShaderRef;
  readonly bindings?: Bindings;
  readonly color: readonly ColorTarget[];
  readonly depth?: DepthTarget;
  /** 只录制，别改自己的状态：彩排时会多调一次，见 RenderGraph.prepare。 */
  draw(context: RasterContext): void;
}

export interface RasterContext {
  readonly encoder: GPURenderPassEncoder;
  /** 彩排：只为了收集管线，把可能用到的都 setPipeline 一遍，视野外的也算。 */
  readonly isRehearsal: boolean;
  /** 这个 pass 画到什么格式上。 */
  readonly targets: TargetFormats;
  /** 设好管线、frame 组和 pass 组；材质组和 draw 组由调用者照返回的布局设。 */
  setPipeline(desc: RasterPipelineDesc): { readonly groupLayouts: readonly GPUBindGroupLayout[] };
}
