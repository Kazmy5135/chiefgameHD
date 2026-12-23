/** 粒子槽按块分给发射器，一块正好是一个计算工作组。 */
export const BLOCK_SIZE = 64;

/** 空闲块的栈。块不需要连续，所以没有碎片问题。 */
export class BlockAllocator {
  private readonly free: number[];

  constructor(blockCount: number) {
    this.free = Array.from({ length: blockCount }, (_, i) => blockCount - 1 - i);
  }

  /** 不够时返回 undefined，不做部分分配。 */
  allocate(count: number): number[] | undefined {
    if (count > this.free.length) return undefined;
    return Array.from({ length: count }, () => this.free.pop()!);
  }

  release(blocks: readonly number[]): void {
    this.free.push(...blocks.toReversed());
  }
}
