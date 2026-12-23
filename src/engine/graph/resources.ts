/** 渲染图里的资源句柄。句柄只描述资源，真正的纹理到执行时才分配。 */

/** full/half/quarter 相对渲染分辨率；也可以给出确切像素。 */
export type TextureSize = 'full' | 'half' | 'quarter' | readonly [width: number, height: number];

export interface TextureDesc {
  readonly format: GPUTextureFormat;
  readonly size: TextureSize;
  /** 数组层数，或 3D 纹理的深度。 */
  readonly layers?: number;
  readonly dimension?: '2d' | '3d';
  readonly mips?: number;
}

/** 尺寸已换算成像素、默认值已补齐的描述，也是纹理池的键。 */
export interface ResolvedTextureDesc {
  readonly format: GPUTextureFormat;
  readonly width: number;
  readonly height: number;
  readonly layers: number;
  readonly dimension: '2d' | '3d';
  readonly mips: number;
}

export interface ViewRange {
  readonly mip?: number;
  readonly mipCount?: number;
  readonly layer?: number;
  readonly layerCount?: number;
}

export class GraphTexture {
  readonly name: string;
  readonly desc: ResolvedTextureDesc;
  /** 外部纹理一开始就有；临时纹理由渲染图在执行时填，用完收回。 */
  gpu: GPUTexture | undefined;
  readonly external: boolean;

  constructor(name: string, desc: ResolvedTextureDesc, external?: GPUTexture) {
    this.name = name;
    this.desc = desc;
    this.gpu = external;
    this.external = external !== undefined;
  }

  get width(): number {
    return this.desc.width;
  }

  get height(): number {
    return this.desc.height;
  }

  /** 只取一级 mip 或一层，用于逐级下采样、逐层画阴影。 */
  view(range: ViewRange): GraphTextureView {
    return new GraphTextureView(this, range);
  }
}

export class GraphTextureView {
  readonly texture: GraphTexture;
  readonly range: ViewRange;

  constructor(texture: GraphTexture, range: ViewRange) {
    this.texture = texture;
    this.range = range;
  }
}

/** 帧内临时缓冲。跨帧保留的缓冲直接用 GPUBuffer。 */
export class GraphBuffer {
  readonly name: string;
  readonly size: number;
  gpu: GPUBuffer | undefined;

  constructor(name: string, size: number) {
    this.name = name;
    this.size = size;
  }
}

export type GraphResource = GraphTexture | GraphBuffer;

export function resolveDesc(desc: TextureDesc, width: number, height: number): ResolvedTextureDesc {
  const divisor = { full: 1, half: 2, quarter: 4 };
  const [w, h] =
    typeof desc.size === 'string'
      ? [Math.ceil(width / divisor[desc.size]), Math.ceil(height / divisor[desc.size])]
      : desc.size;
  return {
    format: desc.format,
    width: w,
    height: h,
    layers: desc.layers ?? 1,
    dimension: desc.dimension ?? '2d',
    mips: desc.mips ?? 1,
  };
}
