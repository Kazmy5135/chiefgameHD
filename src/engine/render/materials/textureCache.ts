import type { PipelineCache } from '../../gpu/pipelineCache.ts';
import type { BuiltinTexture, TextureSlot } from './materialModels.ts';

const BUILTIN_TEXELS: Readonly<Record<BuiltinTexture, readonly number[]>> = {
  white: [255, 255, 255, 255],
  black: [0, 0, 0, 255],
  flatNormal: [128, 128, 255, 255],
};

/** 材质贴图：按来源和色彩空间缓存，自动生成 mip。 */
export class TextureCache {
  private readonly device: GPUDevice;
  private readonly pipelines: PipelineCache;
  private readonly baseUrl: string;
  private readonly builtins = new Map<BuiltinTexture, GPUTexture>();
  private readonly files = new Map<string, Promise<GPUTexture>>();
  private readonly blobs = new WeakMap<Blob, Promise<GPUTexture>>();

  constructor(device: GPUDevice, pipelines: PipelineCache, baseUrl: string) {
    this.device = device;
    this.pipelines = pipelines;
    this.baseUrl = baseUrl;
  }

  async load(source: string | Blob | undefined, slot: TextureSlot): Promise<GPUTexture> {
    if (source === undefined) return this.builtin(slot.fallback);
    const format: GPUTextureFormat = slot.srgb ? 'rgba8unorm-srgb' : 'rgba8unorm';
    if (typeof source !== 'string') {
      const known = this.blobs.get(source) ?? this.upload(source, format, 'embedded');
      this.blobs.set(source, known);
      return known;
    }
    const key = `${source}|${format}`;
    const known = this.files.get(key) ?? this.fetch(source).then((blob) => this.upload(blob, format, source));
    this.files.set(key, known);
    return known;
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

  private async upload(blob: Blob, format: GPUTextureFormat, label: string): Promise<GPUTexture> {
    const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const size: [number, number] = [bitmap.width, bitmap.height];
    const texture = this.device.createTexture({
      label,
      size,
      format,
      mipLevelCount: 1 + Math.floor(Math.log2(Math.max(...size))),
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.device.queue.copyExternalImageToTexture({ source: bitmap }, { texture }, size);
    bitmap.close();
    this.generateMips(texture);
    return texture;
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
