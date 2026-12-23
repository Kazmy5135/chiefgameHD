import type { ResolvedTextureDesc } from './resources.ts';

/** 连续这么多帧没人用的资源会被释放（换分辨率、关掉某个特性之后）。 */
const RETIRE_AFTER_FRAMES = 120;

interface Entry<T> {
  readonly resource: T;
  lastUsed: number;
}

/** 临时纹理和缓冲的复用池。生命周期不重叠的 pass 会拿到同一块显存。 */
export class ResourcePool {
  private readonly device: GPUDevice;
  private readonly textures = new Map<string, Entry<GPUTexture>[]>();
  private readonly buffers = new Map<string, Entry<GPUBuffer>[]>();
  private frame = 0;

  constructor(device: GPUDevice) {
    this.device = device;
  }

  acquireTexture(desc: ResolvedTextureDesc, usage: GPUTextureUsageFlags): GPUTexture {
    const free = this.textures.get(textureKey(desc, usage))?.pop();
    return free?.resource ?? createTexture(this.device, desc, usage, 'transient');
  }

  releaseTexture(desc: ResolvedTextureDesc, usage: GPUTextureUsageFlags, texture: GPUTexture): void {
    release(this.textures, textureKey(desc, usage), texture, this.frame);
  }

  acquireBuffer(size: number): GPUBuffer {
    const free = this.buffers.get(String(size))?.pop();
    if (free) return free.resource;
    const usage =
      GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
    return this.device.createBuffer({ label: 'transient', size, usage });
  }

  releaseBuffer(size: number, buffer: GPUBuffer): void {
    release(this.buffers, String(size), buffer, this.frame);
  }

  endFrame(): void {
    this.frame++;
    retire(this.textures, this.frame - RETIRE_AFTER_FRAMES);
    retire(this.buffers, this.frame - RETIRE_AFTER_FRAMES);
  }
}

export function createTexture(
  device: GPUDevice,
  desc: ResolvedTextureDesc,
  usage: GPUTextureUsageFlags,
  label: string,
): GPUTexture {
  return device.createTexture({
    label,
    format: desc.format,
    size: [desc.width, desc.height, desc.layers],
    dimension: desc.dimension,
    mipLevelCount: desc.mips,
    usage,
  });
}

function textureKey(desc: ResolvedTextureDesc, usage: GPUTextureUsageFlags): string {
  const { format, width, height, layers, dimension, mips } = desc;
  return [format, width, height, layers, dimension, mips, usage].join();
}

function release<T>(pool: Map<string, Entry<T>[]>, key: string, resource: T, frame: number): void {
  const entry = { resource, lastUsed: frame };
  const list = pool.get(key);
  if (list) list.push(entry);
  else pool.set(key, [entry]);
}

function retire<T extends { destroy(): void }>(pool: Map<string, Entry<T>[]>, before: number): void {
  for (const [key, entries] of pool) {
    const kept = entries.filter((entry) => {
      if (entry.lastUsed >= before) return true;
      entry.resource.destroy();
      return false;
    });
    if (kept.length > 0) pool.set(key, kept);
    else pool.delete(key);
  }
}
