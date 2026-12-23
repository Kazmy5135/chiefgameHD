import type { PipelineCache } from '../../gpu/pipelineCache.ts';
import { isKtx2, parseKtx2 } from '../../assets/ktx2.ts';
import { uploadCompressed, type NamedImage } from './compressedTexture.ts';
import type { EngineQuality } from '../quality.ts';
import type { BuiltinTexture, TextureSlot } from './materialModels.ts';
import { TextureUsage } from './textureUsage.ts';

const BUILTIN_TEXELS: Readonly<Record<BuiltinTexture, readonly number[]>> = {
  white: [255, 255, 255, 255],
  black: [0, 0, 0, 255],
  flatNormal: [128, 128, 255, 255],
};

/**
 * 全部常驻贴图：按来源和色彩空间缓存，记着各占多少显存。
 * PNG、WebP、JPG 传成不压缩的并自动生成 mip；KTX2 原样上传，显存是四分之一。
 */
export class TextureCache {
  readonly usage: TextureUsage;
  private readonly device: GPUDevice;
  private readonly pipelines: PipelineCache;
  private readonly baseUrl: string;
  private readonly maxSize: number;
  private readonly builtins = new Map<BuiltinTexture, GPUTexture>();
  private readonly files = new Map<string, Promise<GPUTexture>>();
  private readonly blobs = new WeakMap<Blob, Promise<GPUTexture>>();

  constructor(
    device: GPUDevice,
    pipelines: PipelineCache,
    baseUrl: string,
    { maxTextureSize, textureBudget }: Pick<EngineQuality, 'maxTextureSize' | 'textureBudget'>,
  ) {
    this.device = device;
    this.pipelines = pipelines;
    this.baseUrl = baseUrl;
    this.maxSize = maxTextureSize;
    this.usage = new TextureUsage(textureBudget);
  }

  /** name 只用于统计里认出模型内嵌的图片。 */
  async load(source: string | Blob | undefined, slot: TextureSlot, name = '内嵌图片'): Promise<GPUTexture> {
    if (source === undefined) return this.builtin(slot.fallback);
    const isSrgb = slot.srgb ?? false;
    if (typeof source !== 'string') {
      const known = this.blobs.get(source) ?? this.create(source, isSrgb, name);
      this.blobs.set(source, known);
      return known;
    }
    const key = `${source}|${isSrgb}`;
    const known = this.files.get(key) ?? this.fetch(source).then((blob) => this.create(blob, isSrgb, source));
    this.files.set(key, known);
    return known;
  }

  /** 几个尺寸、格式都一样的 KTX2 拼成一个贴图数组，层首尾相接。每次调用都新建。 */
  async loadArray(paths: readonly string[]): Promise<GPUTexture> {
    const images = await Promise.all(
      paths.map(async (path): Promise<NamedImage> => {
        const blob = await this.fetch(path);
        return { name: path, image: await parseKtx2(await blob.arrayBuffer(), path) };
      }),
    );
    return this.usage.track(uploadCompressed(this.device, images, this.maxSize));
  }

  private builtin(name: BuiltinTexture): GPUTexture {
    let texture = this.builtins.get(name);
    if (!texture) {
      const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST;
      texture = this.device.createTexture({ label: name, size: [1, 1], format: 'rgba8unorm', usage });
      this.device.queue.writeTexture({ texture }, new Uint8Array(BUILTIN_TEXELS[name]), {}, [1, 1]);
      this.builtins.set(name, texture);
    }
    return texture;
  }

  private async fetch(path: string): Promise<Blob> {
    const response = await fetch(`${this.baseUrl}${path}`);
    if (!response.ok) throw new Error(`贴图 ${path} 读取失败：${response.status}`);
    return response.blob();
  }

  private async create(blob: Blob, isSrgb: boolean, name: string): Promise<GPUTexture> {
    const bytes = await blob.arrayBuffer();
    if (!isKtx2(new Uint8Array(bytes))) return this.usage.track(await this.upload(blob, isSrgb, name));
    const image = await parseKtx2(bytes, name);
    // BC5 只有两个分量，本来就没有 sRGB 版本
    if (image.format.endsWith('-srgb') !== isSrgb) {
      const [actual, needed] = isSrgb ? ['线性数据', '颜色'] : ['颜色', '线性数据'];
      throw new Error(`${name} 压缩时当成了${actual}，这个贴图槽要的是${needed}；用 pnpm textures 重新压`);
    }
    return this.usage.track(uploadCompressed(this.device, [{ name, image }], this.maxSize));
  }

  private async upload(blob: Blob, isSrgb: boolean, label: string): Promise<GPUTexture> {
    const bitmap = await this.decode(blob);
    const size: [number, number] = [bitmap.width, bitmap.height];
    const texture = this.device.createTexture({
      label,
      size,
      format: isSrgb ? 'rgba8unorm-srgb' : 'rgba8unorm',
      mipLevelCount: 1 + Math.floor(Math.log2(Math.max(...size))),
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.device.queue.copyExternalImageToTexture({ source: bitmap }, { texture }, size);
    bitmap.close();
    this.generateMips(texture);
    return texture;
  }

  /** 太大的先缩小，再传上显卡。 */
  private async decode(blob: Blob): Promise<ImageBitmap> {
    const options = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' } as const;
    const bitmap = await createImageBitmap(blob, options);
    const scale = this.maxSize / Math.max(bitmap.width, bitmap.height);
    if (scale >= 1) return bitmap;
    const [resizeWidth, resizeHeight] = [bitmap.width, bitmap.height].map((n) => Math.round(n * scale));
    bitmap.close();
    return createImageBitmap(blob, { ...options, resizeWidth, resizeHeight, resizeQuality: 'high' });
  }

  private generateMips(texture: GPUTexture): void {
    const shader = { path: 'engine/render/materials/shaders/mip.wgsl' };
    const bound = this.pipelines.raster({ shader }, { color: [texture.format], depth: undefined });
    const sampler = this.device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
    const encoder = this.device.createCommandEncoder();
    for (let mip = 1; mip < texture.mipLevelCount; mip++) {
      const view = (level: number): GPUTextureView =>
        texture.createView({ baseMipLevel: level, mipLevelCount: 1 });
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: view(mip), loadOp: 'clear', storeOp: 'store' }],
      });
      pass.setPipeline(bound.pipeline);
      pass.setBindGroup(
        1,
        this.device.createBindGroup({
          layout: bound.groupLayouts[1],
          entries: [
            { binding: 0, resource: view(mip - 1) },
            { binding: 1, resource: sampler },
          ],
        }),
      );
      pass.draw(3);
      pass.end();
    }
    this.device.queue.submit([encoder.finish()]);
  }
}
