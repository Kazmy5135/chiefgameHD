import { Random } from '../../src/engine/core/random.ts';
import type { Flipbook } from '../../src/plugins/vfx/textures/flipbook.ts';
import { coordinate, smoothstep, StaggeredFluid, type VectorField } from './staggeredFluid.ts';
import { TilingNoise } from './tilingNoise.ts';

type Settings = Flipbook['simulation'];

/** 汽冷下来、浮力减半要多久，占总时长的比例。 */
const COOLING = 0.4;
/** 花纹坐标往当前位置回收的快慢，按总时长算几次；不回收的话后期会被拉成直线。 */
const PATTERN_RENEWALS = 3;

/** 误差补回多少；0.5 是完整的 MacCormack，略少一点更平顺。 */
const SHARPENING = 0.4;

/** 某一时刻的烟，交给渲染。边长都是 size，按 x、y、z 顺序存。 */
export interface SmokeFrame {
  readonly size: number;
  readonly density: Float32Array;
  /** 每一点的烟最初在哪（0–1），用来贴比网格更细的花纹；跟着流动一起被拉扯。 */
  readonly origin: Readonly<VectorField>;
  /** 格子正中的速度，立方体边长/秒。 */
  readonly velocity: Readonly<VectorField>;
}

/**
 * 一团汽在边长为 1 的立方体里翻卷、散开。+Y 向上，+Z 朝观察者。
 * 减掉整团的平均速度，汽团始终留在正中，上升和飘移由粒子系统负责。
 */
export class SmokeSimulation {
  private readonly settings: Settings;
  private readonly fluid: StaggeredFluid;
  private density: Float32Array;
  private origin: VectorField;
  private time = 0;

  constructor(settings: Settings) {
    this.settings = settings;
    this.fluid = new StaggeredFluid(settings.resolution);
    this.density = new Float32Array(this.fluid.cells);
    this.origin = this.fluid.vector();
    this.seed();
    this.fluid.project();
  }

  step(dt: number): void {
    this.addBuoyancy(dt);
    this.confineVorticity(dt);
    this.removeDrift();
    this.fluid.project();
    this.advect(dt);
    this.time += dt;
  }

  snapshot(): SmokeFrame {
    const { fluid, density, origin } = this;
    const { size, velocity, cells } = fluid;
    const centered = fluid.vector();
    velocity.forEach((component, axis) => {
      const stride = size ** axis;
      for (let i = 0; i < cells - stride; i++) {
        centered[axis][i] = (component[i] + component[i + stride]) / (2 * size);
      }
    });
    return {
      size,
      density: density.slice(),
      origin: [origin[0].slice(), origin[1].slice(), origin[2].slice()],
      velocity: centered,
    };
  }

  /** 几个大小不一的球拼成起始形状，加上杂乱的初始翻卷。 */
  private seed(): void {
    const { settings, fluid, origin } = this;
    const { size } = fluid;
    const random = new Random(settings.seed);
    const noise = new TilingNoise(settings.seed);
    const lobes = Array.from({ length: settings.lobes }, () => {
      const height = random.range(-1, 1);
      const angle = random.range(0, 2 * Math.PI);
      const distance = settings.spread * Math.cbrt(random.next());
      const ring = Math.sqrt(1 - height * height) * distance;
      const center = [0.5 + Math.cos(angle) * ring, 0.5 + height * distance, 0.5 + Math.sin(angle) * ring];
      return { center, radius: random.range(...settings.lobeRadius) };
    });
    for (let i = 0; i < fluid.cells; i++) {
      const at = [0, 1, 2].map((axis) => (coordinate(i, axis, size) + 0.5) / size);
      const [x, y, z] = at;
      const wobble = noise.fbm(x * 9, y * 9, z * 9) * 0.3;
      for (const { center, radius } of lobes) {
        const offset = Math.sqrt(at.reduce((sum, value, axis) => sum + (value - center[axis]) ** 2, 0));
        this.density[i] = Math.max(this.density[i], smoothstep(1.1, 0.6, offset / radius + wobble));
      }
      for (let axis = 0; axis < 3; axis++) {
        origin[axis][i] = at[axis];
        const shift = axis * 21.3;
        const frequency = settings.swirlFrequency;
        // 只叠两层：再细的涡网格表示不了，会变成方块
        const swirl = noise.fbm(x * frequency + shift, y * frequency - shift, z * frequency + shift * 0.5, 2);
        fluid.velocity[axis][i] = swirl * settings.swirl * size * (0.15 + 0.85 * this.density[i]);
      }
    }
  }

  private addBuoyancy(dt: number): void {
    const { settings, fluid, density } = this;
    const heat = 0.5 ** (this.time / (settings.duration * COOLING));
    const lift = settings.buoyancy * heat * dt * fluid.size;
    const vertical = fluid.velocity[1];
    for (let i = fluid.size; i < density.length; i++) {
      vertical[i] += lift * 0.5 * (density[i] + density[i - fluid.size]);
    }
  }

  /** 涡度约束：找出涡的中心，沿切向补一点力，抵消数值耗散。 */
  private confineVorticity(dt: number): void {
    const { fluid, density, settings } = this;
    const { size, cells } = fluid;
    const [u, v, w] = fluid.velocity;
    const [dy, dz] = [size, size * size];
    const [cx, cy, cz] = fluid.vector();
    const magnitude = new Float32Array(cells);
    for (let i = dz + dy + 1; i < cells - dz - dy - 1; i++) {
      cx[i] = 0.5 * (w[i + dy] - w[i - dy] - v[i + dz] + v[i - dz]);
      cy[i] = 0.5 * (u[i + dz] - u[i - dz] - w[i + 1] + w[i - 1]);
      cz[i] = 0.5 * (v[i + 1] - v[i - 1] - u[i + dy] + u[i - dy]);
      magnitude[i] = Math.sqrt(cx[i] * cx[i] + cy[i] * cy[i] + cz[i] * cz[i]);
    }
    const strength = settings.vorticity * dt;
    for (let i = dz + dy + 1; i < cells - dz - dy - 1; i++) {
      if (density[i] < 0.01) continue;
      const gx = magnitude[i + 1] - magnitude[i - 1];
      const gy = magnitude[i + dy] - magnitude[i - dy];
      const gz = magnitude[i + dz] - magnitude[i - dz];
      const scale =
        (strength * Math.min(density[i] * 4, 1)) / (Math.sqrt(gx * gx + gy * gy + gz * gz) + 1e-4);
      u[i] += (gy * cz[i] - gz * cy[i]) * scale;
      v[i] += (gz * cx[i] - gx * cz[i]) * scale;
      w[i] += (gx * cy[i] - gy * cx[i]) * scale;
    }
  }

  private removeDrift(): void {
    const { density } = this;
    let mass = 1e-6;
    for (const value of density) mass += value;
    for (const component of this.fluid.velocity) {
      let momentum = 0;
      for (let i = 0; i < density.length; i++) momentum += component[i] * density[i];
      const drift = momentum / mass;
      for (let i = 0; i < density.length; i++) component[i] -= drift;
    }
  }

  private advect(dt: number): void {
    const { fluid, density } = this;
    const sources = fluid.traceCenters(-dt);
    const moved = fluid.resample(density, sources);
    this.origin = [0, 1, 2].map((axis) => {
      const origin = fluid.resample(this.origin[axis], sources);
      const renewal = 1 - Math.exp((-PATTERN_RENEWALS * dt) / this.settings.duration);
      for (let i = 0; i < origin.length; i++) {
        origin[i] += ((coordinate(i, axis, fluid.size) + 0.5) / fluid.size - origin[i]) * renewal;
      }
      return origin;
    }) as VectorField;
    // MacCormack 修正：再反向平流一次，把量出来的误差补回去，边缘才不会越来越糊；
    // 结果限在来处八格的最小最大之间，否则误差会自己越长越尖，拉出一道道直线
    const returned = fluid.resample(moved, fluid.traceCenters(dt));
    const kept = Math.exp(-this.settings.dissipation * dt);
    for (let i = 0; i < moved.length; i++) {
      if (moved[i] < 1e-5) continue;
      const corrected = moved[i] + SHARPENING * (density[i] - returned[i]);
      moved[i] = clampToSource(corrected, density, fluid.size, sources, i) * kept;
    }
    this.density = moved;
    fluid.advectVelocity(dt);
  }
}

function clampToSource(
  value: number,
  field: Float32Array,
  size: number,
  [px, py, pz]: VectorField,
  index: number,
): number {
  const base = (px[index] | 0) + size * ((py[index] | 0) + size * (pz[index] | 0));
  let low = Infinity;
  let high = -Infinity;
  for (let corner = 0; corner < 8; corner++) {
    const near = field[base + (corner & 1) + size * ((corner >> 1) & 1) + size * size * (corner >> 2)];
    if (near < low) low = near;
    if (near > high) high = near;
  }
  return Math.min(Math.max(value, low), high);
}

/** 汽团有多大：以正中为圆心，画面上装下 98% 的烟要多大的半径。 */
export function visibleRadius({ density, size }: SmokeFrame): number {
  const histogram = new Float64Array(size);
  let total = 0;
  for (let i = 0; i < density.length; i++) {
    const x = (i % size) + 0.5 - size / 2;
    const y = (((i / size) | 0) % size) + 0.5 - size / 2;
    histogram[Math.min(Math.sqrt(x * x + y * y) | 0, size - 1)] += density[i];
    total += density[i];
  }
  let sum = 0;
  const radius = histogram.findIndex((mass) => (sum += mass) > total * 0.98);
  return (radius + 1) / size;
}
