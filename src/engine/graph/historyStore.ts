import { createTexture } from './resourcePool.ts';
import type { GraphTexture, ResolvedTextureDesc } from './resources.ts';

export interface HistoryTextures {
  readonly current: GraphTexture;
  readonly previous: GraphTexture;
  readonly valid: boolean;
}

interface HistoryPair {
  readonly key: string;
  readonly textures: readonly [GPUTexture, GPUTexture];
  index: 0 | 1;
  valid: boolean;
  /** 本帧有没有被用到；没用到的下一帧内容就算过期。 */
  touched: boolean;
}

/** 跨帧纹理（TAA、时域累积用）。尺寸或格式变了会重建，内容随之失效。 */
export class HistoryStore {
  private readonly device: GPUDevice;
  private readonly usage: (desc: ResolvedTextureDesc) => GPUTextureUsageFlags;
  private readonly pairs = new Map<string, HistoryPair>();

  constructor(device: GPUDevice, usage: (desc: ResolvedTextureDesc) => GPUTextureUsageFlags) {
    this.device = device;
    this.usage = usage;
  }

  acquire(
    name: string,
    desc: ResolvedTextureDesc,
  ): { current: GPUTexture; previous: GPUTexture; valid: boolean } {
    const key = JSON.stringify(desc);
    let pair = this.pairs.get(name);
    if (pair?.key !== key) {
      pair?.textures.forEach((texture) => texture.destroy());
      const create = (): GPUTexture => createTexture(this.device, desc, this.usage(desc), name);
      pair = { key, textures: [create(), create()], index: 0, valid: false, touched: false };
      this.pairs.set(name, pair);
    }
    pair.touched = true;
    return { current: pair.textures[pair.index], previous: pair.textures[1 - pair.index], valid: pair.valid };
  }

  endFrame(): void {
    for (const pair of this.pairs.values()) {
      pair.valid = pair.touched;
      if (pair.touched) pair.index = pair.index === 0 ? 1 : 0;
      pair.touched = false;
    }
  }

  /** 切镜头、换场景时丢掉全部历史。 */
  invalidate(): void {
    for (const pair of this.pairs.values()) {
      pair.valid = false;
      pair.touched = false;
    }
  }
}
