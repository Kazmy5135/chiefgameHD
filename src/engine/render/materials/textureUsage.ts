const MEGABYTE = 1024 * 1024;

export interface TextureRecord {
  readonly name: string;
  readonly format: GPUTextureFormat;
  readonly width: number;
  readonly height: number;
  readonly megabytes: number;
}

/** 常驻贴图占了多少显存。只管从文件读进来的，渲染用的中间纹理不算。 */
export class TextureUsage {
  /** 兆字节。 */
  readonly budget: number;
  private readonly list: TextureRecord[] = [];

  constructor(budget: number) {
    this.budget = budget;
  }

  /** 从大到小。 */
  get records(): readonly TextureRecord[] {
    return this.list.toSorted((a, b) => b.megabytes - a.megabytes);
  }

  get total(): number {
    return this.list.reduce((sum, { megabytes }) => sum + megabytes, 0);
  }

  track(texture: GPUTexture): GPUTexture {
    const { label: name, format, width, height } = texture;
    const wasWithin = this.total <= this.budget;
    this.list.push({ name, format, width, height, megabytes: textureBytes(texture) / MEGABYTE });
    if (wasWithin && this.total > this.budget) {
      console.warn(
        `贴图超出预算：${this.total.toFixed(0)} / ${this.budget} MB，最大的是 ${this.records[0].name}`,
      );
    }
    return texture;
  }
}

type TextureShape = Pick<GPUTexture, 'format' | 'width' | 'height' | 'depthOrArrayLayers' | 'mipLevelCount'>;

export function textureBytes({
  format,
  width,
  height,
  depthOrArrayLayers,
  mipLevelCount,
}: TextureShape): number {
  const isCompressed = format.startsWith('bc');
  let bytes = 0;
  for (let mip = 0; mip < mipLevelCount; mip++) {
    const [w, h] = [Math.max(1, width >> mip), Math.max(1, height >> mip)];
    bytes += isCompressed ? Math.ceil(w / 4) * Math.ceil(h / 4) * 16 : w * h * 4;
  }
  return bytes * depthOrArrayLayers;
}
