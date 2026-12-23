/** 可复现的随机数（mulberry32）。模拟和生成一律用它，不用 Math.random，截图才能逐像素重现。 */
export class Random {
  private readonly seed: number;
  private state: number;
  private readonly children: Random[] = [];

  constructor(seed: number) {
    this.seed = seed >>> 0;
    this.state = this.seed;
  }

  /** 回到序列开头，派生出去的也一起。 */
  reset(): void {
    this.state = this.seed;
    for (const child of this.children) child.reset();
  }

  /** [0, 1) */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /**
   * 派生一个独立的序列，各系统互不影响顺序。原序列会一直记着它，好一起重置；
   * 大量短命的东西（粒子）不要各派生一个，直接用 next()。
   */
  fork(): Random {
    const child = new Random(this.next() * 4294967296);
    this.children.push(child);
    return child;
  }
}
