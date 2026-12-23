/** 四方连续的噪声。坐标 u、v 走一个周期（0–1）正好首尾相接，频率必须是整数。 */
export interface CellSample {
  /** 到最近、第二近的点的距离，单位是格。 */
  readonly nearest: number;
  readonly second: number;
  /** 最近那个点自带的随机数 0–1。 */
  readonly id: number;
}

export interface SpotSample {
  /** 到斑心的距离，以这块斑自己的半径为 1。 */
  readonly distance: number;
  /** 这块斑的半径，单位是格。 */
  readonly radius: number;
  readonly id: number;
}

export interface FractalOptions {
  readonly octaves?: number;
  /** 每一层比上一层弱多少。 */
  readonly gain?: number;
}

export class TileNoise {
  private readonly seed: number;

  constructor(seed: number) {
    this.seed = seed;
  }

  /** 梯度噪声，约 -1 到 1。u、v 方向频率可以不同，用来画拉长的纤维。 */
  gradient(u: number, v: number, frequencyU: number, frequencyV = frequencyU, layer = 0): number {
    const x = u * frequencyU;
    const y = v * frequencyV;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const corner = (dx: number, dy: number): number => {
      const angle = this.hash(wrap(x0 + dx, frequencyU), wrap(y0 + dy, frequencyV), layer) * Math.PI * 2;
      return Math.cos(angle) * (fx - dx) + Math.sin(angle) * (fy - dy);
    };
    const sx = fade(fx);
    const sy = fade(fy);
    const top = lerp(corner(0, 0), corner(1, 0), sx);
    const bottom = lerp(corner(0, 1), corner(1, 1), sx);
    return lerp(top, bottom, sy) * Math.SQRT2;
  }

  /** 多层叠加的梯度噪声，约 -1 到 1。 */
  fractal(
    u: number,
    v: number,
    frequencyU: number,
    frequencyV = frequencyU,
    { octaves = 4, gain = 0.5 }: FractalOptions = {},
  ): number {
    let sum = 0;
    let weight = 1;
    let total = 0;
    for (let octave = 0; octave < octaves; octave++) {
      const scale = 2 ** octave;
      sum += weight * this.gradient(u, v, frequencyU * scale, frequencyV * scale, octave);
      total += weight;
      weight *= gain;
    }
    return sum / total;
  }

  /** 尖脊：0 到 1，脊线处为 1。画筋、裂缝、木纹用。 */
  ridge(u: number, v: number, frequencyU: number, frequencyV = frequencyU, options?: FractalOptions): number {
    return 1 - Math.min(1, Math.abs(this.fractal(u, v, frequencyU, frequencyV, options)) * 2.5);
  }

  /** 细胞噪声：每格一个随机点。画砂眼、碎片、龟裂用。 */
  cells(u: number, v: number, frequencyU: number, frequencyV = frequencyU, layer = 0): CellSample {
    const x = u * frequencyU;
    const y = v * frequencyV;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    let nearest = 9;
    let second = 9;
    let id = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cellX = wrap(x0 + dx, frequencyU);
        const cellY = wrap(y0 + dy, frequencyV);
        const pointX = x0 + dx + this.hash(cellX, cellY, layer + 101);
        const pointY = y0 + dy + this.hash(cellX, cellY, layer + 202);
        const distance = Math.hypot(pointX - x, pointY - y);
        if (distance < nearest) {
          second = nearest;
          nearest = distance;
          id = this.hash(cellX, cellY, layer + 303);
        } else if (distance < second) second = distance;
      }
    }
    return { nearest, second, id };
  }

  /** 把坐标推歪，让规则的图案看不出规则。 */
  warp(u: number, v: number, amount: number, frequency: number): [number, number] {
    return [
      u + amount * this.fractal(u, v, frequency, frequency, { octaves: 3 }),
      v + amount * this.fractal(v, u, frequency, frequency, { octaves: 3 }),
    ];
  }

  /**
   * 零散的圆斑：每格至多一个，share 是有斑的格子比例。返回离斑心的距离除以半径，1 以外没有斑。
   * 和 cells 不同，斑不会在格子交界处被切断。
   */
  spots(u: number, v: number, frequency: number, radius: number, share: number, layer = 0): SpotSample {
    const x = u * frequency;
    const y = v * frequency;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    let spot: SpotSample = { distance: Infinity, radius, id: 0 };
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cellX = wrap(x0 + dx, frequency);
        const cellY = wrap(y0 + dy, frequency);
        const id = this.hash(cellX, cellY, layer + 404) / share;
        if (id >= 1) continue;
        const own = radius * (0.35 + 0.65 * id);
        const pointX = x0 + dx + this.hash(cellX, cellY, layer + 505);
        const pointY = y0 + dy + this.hash(cellX, cellY, layer + 606);
        const distance = Math.hypot(pointX - x, pointY - y) / own;
        if (distance < spot.distance) spot = { distance, radius: own, id };
      }
    }
    return spot;
  }

  private hash(x: number, y: number, layer: number): number {
    let h = this.seed;
    for (const part of [x, y, layer]) h = scramble(h ^ (part + 0x9e3779b9));
    return h / 4294967296;
  }
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(low: number, high: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

/** murmur3 的收尾步骤：相邻的整数打散成互不相关的数，噪声才没有方向性。 */
function scramble(value: number): number {
  let h = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function wrap(value: number, period: number): number {
  return ((value % period) + period) % period;
}
