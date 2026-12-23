import type { ResourcePool } from './resourcePool.ts';
import { GraphBuffer, type GraphResource } from './resources.ts';

/** 临时纹理一律带齐用途，这样不同 pass 之间更容易复用同一块。 */
export function usageFor(format: GPUTextureFormat, dimension: '2d' | '3d'): GPUTextureUsageFlags {
  const common = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST;
  const attachment = dimension === '2d' ? GPUTextureUsage.RENDER_ATTACHMENT : 0;
  const isStorable = !format.startsWith('depth') && !format.endsWith('-srgb');
  return common | attachment | (isStorable ? GPUTextureUsage.STORAGE_BINDING : 0);
}

/** 轮到第一个用它的 pass 时才分配。 */
export function allocate(resource: GraphResource, pool: ResourcePool): void {
  if (resource instanceof GraphBuffer) resource.gpu = pool.acquireBuffer(resource.size);
  else if (!resource.external) {
    resource.gpu = pool.acquireTexture(
      resource.desc,
      usageFor(resource.desc.format, resource.desc.dimension),
    );
  }
}

/** 最后一个用它的 pass 录完就还回去。 */
export function release(resource: GraphResource, pool: ResourcePool): void {
  if (resource instanceof GraphBuffer) pool.releaseBuffer(resource.size, resource.gpu!);
  else if (!resource.external) {
    const { format, dimension } = resource.desc;
    pool.releaseTexture(resource.desc, usageFor(format, dimension), resource.gpu!);
  }
}
