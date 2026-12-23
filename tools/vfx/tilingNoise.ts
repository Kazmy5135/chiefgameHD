import { Random } from '../../src/engine/core/random.ts';

const SIZE = 64;
const MASK = SIZE - 1;

/** 预先算好的平铺值噪声，每 64 个单位重复一次，花纹大小约 1 个单位。 */
export class TilingNoise {
  private readonly values = new Float32Array(SIZE ** 3);

  constructor(seed: number) {
    const random = new Random(seed ^ 0x5bd1e995);
    for (let i = 0; i < this.values.length; i++) this.values[i] = random.range(-1, 1);
  }

  /** 几层叠加，约 -1 到 1。每层转一个角度，看不出网格的横平竖直。 */
  fbm(x: number, y: number, z: number, octaves = 4): number {
    let sum = 0;
    let amplitude = 0.85;
    for (let octave = 0; octave < octaves; octave++) {
      sum += amplitude * this.sample(x, y, z);
      amplitude *= 0.5;
      // 三行两两垂直，整体放大约 2 倍
      const nextX = 1.6 * y + 1.2 * z + 5.3;
      const nextY = -1.6 * x + 0.72 * y - 0.96 * z - 3.1;
      const nextZ = -1.2 * x - 0.96 * y + 1.28 * z + 7.7;
      x = nextX;
      y = nextY;
      z = nextZ;
    }
    return sum;
  }

  private sample(x: number, y: number, z: number): number {
    const { values } = this;
    const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
    const [fx, fy, fz] = [fade(x - ix), fade(y - iy), fade(z - iz)];
    const [x0, x1] = [ix & MASK, (ix + 1) & MASK];
    const [y0, y1] = [(iy & MASK) * SIZE, ((iy + 1) & MASK) * SIZE];
    const [z0, z1] = [(iz & MASK) * SIZE * SIZE, ((iz + 1) & MASK) * SIZE * SIZE];
    const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
    const near = mix(
      mix(values[x0 + y0 + z0], values[x1 + y0 + z0], fx),
      mix(values[x0 + y1 + z0], values[x1 + y1 + z0], fx),
      fy,
    );
    const far = mix(
      mix(values[x0 + y0 + z1], values[x1 + y0 + z1], fx),
      mix(values[x0 + y1 + z1], values[x1 + y1 + z1], fx),
      fy,
    );
    return mix(near, far, fz);
  }
}

function fade(t: number): number {
  return t * t * (3 - 2 * t);
}
