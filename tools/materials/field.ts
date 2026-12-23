import type { Random } from '../../src/engine/core/random.ts';

/** 一张四方连续的单通道浮点图，边长是像素数。 */
export class Field {
  readonly size: number;
  readonly data: Float32Array;

  constructor(size: number, data = new Float32Array(size * size)) {
    this.size = size;
    this.data = data;
  }

  /** 逐像素求值，u、v 取像素中心。 */
  static paint(size: number, value: (u: number, v: number) => number): Field {
    const field = new Field(size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) field.data[y * size + x] = value((x + 0.5) / size, (y + 0.5) / size);
    }
    return field;
  }

  /** 越界时绕回另一边。 */
  at(x: number, y: number): number {
    const { size } = this;
    return this.data[(((y % size) + size) % size) * size + (((x % size) + size) % size)]!;
  }

  /** 拉到 0–1。 */
  normalized(): Field {
    let low = Infinity;
    let high = -Infinity;
    for (const value of this.data) {
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    const range = high - low || 1;
    return new Field(
      this.size,
      this.data.map((value) => (value - low) / range),
    );
  }

  /**
   * 直方图拉平：0–1 之间每个值占的面积一样大。
   * 着色器里「大于 1 - a」就正好盖住 a 的面积，覆盖率参数才有准数。
   */
  equalized(): Field {
    const sorted = this.data.toSorted();
    return new Field(
      this.size,
      this.data.map((value) => (countBelow(sorted, value) + 0.5) / sorted.length),
    );
  }
}

/** 二分查找：升序数组里有多少个数小于 value。 */
function countBelow(sorted: Float32Array, value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (sorted[middle]! < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

export interface Stroke {
  /** 起点和走向，单位是整张图；方向 0 是 +U，π/2 是 +V。 */
  readonly u: number;
  readonly v: number;
  readonly angle: number;
  readonly length: number;
  /** 半宽，单位是整张图。 */
  readonly radius: number;
  /** 沿途的强度，t 从 0 到 1。 */
  readonly strength: (t: number) => number;
  /** 左右摆动的幅度，单位是整张图。 */
  readonly wander?: number;
}

/** 画一笔，和已有的取较大值。划痕、流痕都靠它。 */
export function drawStroke(field: Field, stroke: Stroke, random: Random): void {
  const { size, data } = field;
  const radius = Math.max(0.75, stroke.radius * size);
  const steps = Math.ceil(stroke.length * size);
  const reach = Math.ceil(radius);
  const wander = (stroke.wander ?? 0) * size;
  const phase = random.range(0, Math.PI * 2);
  const waves = random.range(1, 3);
  for (let step = 0; step <= steps; step++) {
    const t = step / steps;
    const side = wander * Math.sin(phase + t * waves * Math.PI * 2);
    const x = stroke.u * size + Math.cos(stroke.angle) * step - Math.sin(stroke.angle) * side;
    const y = stroke.v * size + Math.sin(stroke.angle) * step + Math.cos(stroke.angle) * side;
    const strength = stroke.strength(t);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const px = Math.round(x) + dx;
        const py = Math.round(y) + dy;
        const falloff = 1 - Math.hypot(px - x, py - y) / radius;
        if (falloff <= 0) continue;
        const index = (((py % size) + size) % size) * size + (((px % size) + size) % size);
        data[index] = Math.max(data[index]!, strength * Math.min(1, falloff * 1.5));
      }
    }
  }
}
