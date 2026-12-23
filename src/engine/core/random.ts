/** 可复现的随机数（mulberry32）。模拟和生成一律用它，不用 Math.random，截图才能逐像素重现。 */
export class Random {
  private readonly seed: number;
  private state: number;

  constructor(seed: number) {
    this.seed = seed >>> 0;
    this.state = this.seed;
  }

  /** 回到序列开头。 */
  reset(): void {
    this.state = this.seed;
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

  /** 派生一个独立的序列，各系统互不影响顺序。 */
  fork(): Random {
    return new Random(this.next() * 4294967296);
  }
}
