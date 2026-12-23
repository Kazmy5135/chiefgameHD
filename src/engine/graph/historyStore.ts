import { createTexture } from './resourcePool.ts';
import type { GraphTexture, ResolvedTextureDesc } from './resources.ts';

export interface HistoryTextures {
  readonly current: GraphTexture;
  readonly previous: GraphTexture;
  readonly valid: boolean;
}

interface HistoryPair {
  readonly desc: ResolvedTextureDesc;
  readonly textures: readonly [GPUTexture, GPUTexture];
  index: 0 | 1;
  valid: boolean;
  /** 本帧有没有被用到；没用到的下一帧内容就算过期。 */
  touched: boolean;
}

/** 拿到的一对纹理。刚换过尺寸时，上一帧的内容还在 outgrown 里，要先搬进 previous。 */
interface AcquiredPair {
  readonly current: GPUTexture;
  readonly previous: GPUTexture;
  readonly valid: boolean;
  readonly outgrown: GPUTexture | undefined;
}

/** 跨帧纹理（TAA、时域累积用）。只变了长宽会重建并留着内容，别的变了内容随之失效。 */
export class HistoryStore {
  private readonly device: GPUDevice;
  private readonly usage: (desc: ResolvedTextureDesc) => GPUTextureUsageFlags;
  private readonly pairs = new Map<string, HistoryPair>();
  /** 换下来的，这一帧可能还要读，提交以后再销毁。 */
  private outgrown: GPUTexture[] = [];

  constructor(device: GPUDevice, usage: (desc: ResolvedTextureDesc) => GPUTextureUsageFlags) {
    this.device = device;
    this.usage = usage;
  }

  acquire(name: string, desc: ResolvedTextureDesc): AcquiredPair {
    const known = this.pairs.get(name);
    const isSame = known !== undefined && describe(known.desc) === describe(desc);
    const pair = isSame ? known : this.create(name, desc);
    let outgrown: GPUTexture | undefined;
    if (known && !isSame) {
      this.outgrown.push(...known.textures);
      if (known.valid && canResample(known.desc, desc)) {
        outgrown = known.textures[1 - known.index];
        pair.valid = true;
      }
    }
    pair.touched = true;
    const { textures, index, valid } = pair;
    return { current: textures[index], previous: textures[1 - index], valid, outgrown };
  }

  /** 提交以后调用。 */
  endFrame(): void {
    for (const texture of this.outgrown) texture.destroy();
    this.outgrown = [];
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

  private create(name: string, desc: ResolvedTextureDesc): HistoryPair {
    const create = (): GPUTexture => createTexture(this.device, desc, this.usage(desc), name);
    const pair: HistoryPair = {
      desc,
      textures: [create(), create()],
      index: 0,
      valid: false,
      touched: false,
    };
    this.pairs.set(name, pair);
    return pair;
  }
}

function describe(desc: ResolvedTextureDesc): string {
  return JSON.stringify(desc);
}

/** 只有长宽不同的单层贴图，内容可以搬过去。 */
function canResample(from: ResolvedTextureDesc, to: ResolvedTextureDesc): boolean {
  const { width, height } = to;
  const isFlat = to.dimension === '2d' && to.layers === 1 && to.mips === 1;
  return isFlat && describe({ ...from, width, height }) === describe(to);
}
