/** 三个分量各一张场。 */
export type VectorField = [Float32Array, Float32Array, Float32Array];

const PRESSURE_ITERATIONS = 20;
const OVER_RELAXATION = 1.7;

/**
 * 交错网格上的不可压缩流体：速度存在格子的面上，压力存在格子正中。
 * 都存在正中的话，相邻两格的压力会各走各的，密度会堆成一道道横纹。
 * 长度以格为单位，速度是格/秒；velocity[a] 的第 i 个值在格 i 沿 a 轴负方向的那个面上。
 */
export class StaggeredFluid {
  readonly size: number;
  readonly cells: number;
  velocity: VectorField;
  private readonly strides: readonly [number, number, number];
  private readonly pressure: Float32Array;
  private readonly divergence: Float32Array;

  constructor(size: number) {
    this.size = size;
    this.cells = size ** 3;
    this.strides = [1, size, size * size];
    this.velocity = this.vector();
    this.pressure = new Float32Array(this.cells);
    this.divergence = new Float32Array(this.cells);
  }

  vector(): VectorField {
    return [new Float32Array(this.cells), new Float32Array(this.cells), new Float32Array(this.cells)];
  }

  /** 解压力，去掉散度。边界敞开，压力为 0。 */
  project(): void {
    const { size, strides, velocity, divergence, pressure } = this;
    const [u, v, w] = velocity;
    const [, dy, dz] = strides;
    for (let z = 1; z < size - 1; z++) {
      for (let y = 1; y < size - 1; y++) {
        const row = y * dy + z * dz;
        for (let i = row + 1; i < row + size - 1; i++) {
          divergence[i] = u[i + 1] - u[i] + v[i + dy] - v[i] + w[i + dz] - w[i];
        }
      }
    }
    for (let k = 0; k < PRESSURE_ITERATIONS * 2; k++) this.relax(k & 1);
    velocity.forEach((component, axis) => {
      const stride = strides[axis];
      for (let i = stride; i < component.length; i++) component[i] -= pressure[i] - pressure[i - stride];
    });
  }

  /** 每格正中沿流动走 dt 秒后的位置；dt 为负就是往回找来处。 */
  traceCenters(dt: number): VectorField {
    const { size, velocity, strides } = this;
    const target = this.vector();
    const last = this.cells - strides[2] - strides[1] - 1;
    for (let axis = 0; axis < 3; axis++) {
      const component = velocity[axis];
      const stride = strides[axis];
      const out = target[axis];
      for (let i = 0; i < this.cells; i++) {
        const center = i < last ? (component[i] + component[i + stride]) * 0.5 : component[i];
        out[i] = clamp(coordinate(i, axis, size) + center * dt, size);
      }
    }
    return target;
  }

  /** 按给定位置采样一张存在格子正中的场。 */
  resample(field: Float32Array, [px, py, pz]: VectorField): Float32Array {
    const result = new Float32Array(field.length);
    for (let i = 0; i < result.length; i++) result[i] = trilinear(field, this.size, px[i], py[i], pz[i]);
    return result;
  }

  /** 速度被自己带着走。 */
  advectVelocity(dt: number): void {
    this.velocity = [this.advectComponent(0, dt), this.advectComponent(1, dt), this.advectComponent(2, dt)];
  }

  private advectComponent(axis: number, dt: number): Float32Array {
    const { size, cells, velocity, strides } = this;
    const own = velocity[axis];
    const step = strides[axis];
    const result = new Float32Array(cells);
    const position = [0, 0, 0];
    const last = cells - strides[2] - strides[1] - 1;
    for (let i = step; i < last; i++) {
      for (let other = 0; other < 3; other++) {
        const field = velocity[other];
        const stride = strides[other];
        // 面上只存了自己的分量，另外两个取周围四个面的平均
        const speed =
          other === axis
            ? own[i]
            : (field[i] + field[i + stride] + field[i - step] + field[i - step + stride]) * 0.25;
        position[other] = clamp(coordinate(i, other, size) - speed * dt, size);
      }
      result[i] = trilinear(own, size, position[0], position[1], position[2]);
    }
    return result;
  }

  /** 红黑两色交替更新，每次只用另一色的新值。 */
  private relax(color: number): void {
    const { size, pressure: p, divergence, strides } = this;
    const [, dy, dz] = strides;
    for (let z = 1; z < size - 1; z++) {
      for (let y = 1; y < size - 1; y++) {
        const row = y * dy + z * dz;
        for (let i = row + 1 + ((y + z + color) & 1); i < row + size - 1; i += 2) {
          const around = p[i - 1] + p[i + 1] + p[i - dy] + p[i + dy] + p[i - dz] + p[i + dz];
          p[i] += OVER_RELAXATION * ((around - divergence[i]) / 6 - p[i]);
        }
      }
    }
  }
}

/** 第 index 格在某个轴上的坐标。 */
export function coordinate(index: number, axis: number, size: number): number {
  if (axis === 0) return index % size;
  return axis === 1 ? ((index / size) | 0) % size : (index / (size * size)) | 0;
}

function clamp(value: number, size: number): number {
  const limit = size - 1.001;
  return value < 0 ? 0 : value > limit ? limit : value;
}

/** 坐标以格为单位，要求 0 ≤ x、y、z < size − 1。 */
export function trilinear(field: Float32Array, size: number, x: number, y: number, z: number): number {
  const x0 = x | 0;
  const y0 = y | 0;
  const z0 = z | 0;
  const fx = x - x0;
  const fy = y - y0;
  const i = x0 + size * (y0 + size * z0);
  const j = i + size * size;
  const a = field[i] + (field[i + 1] - field[i]) * fx;
  const b = field[i + size] + (field[i + size + 1] - field[i + size]) * fx;
  const c = field[j] + (field[j + 1] - field[j]) * fx;
  const d = field[j + size] + (field[j + size + 1] - field[j + size]) * fx;
  const near = a + (b - a) * fy;
  return near + (c + (d - c) * fy - near) * (z - z0);
}

export function smoothstep(from: number, to: number, value: number): number {
  const t = Math.min(Math.max((value - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
}
