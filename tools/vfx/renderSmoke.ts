import type { Flipbook } from '../../src/plugins/vfx/textures/flipbook.ts';
import type { SmokeFrame } from './smokeSimulation.ts';
import { smoothstep, trilinear } from './staggeredFluid.ts';
import { TilingNoise } from './tilingNoise.ts';

/** 视线方向的层数。 */
const DEPTH = 96;
/** 絮的花纹：格子宽度里有多少个。 */
const DETAIL_FREQUENCY = 24;
/** 与 shaders/lib/scattering.wgsl 的 multipleScattering 同一套近似（各向同性时）。 */
const SCATTERING = [
  { energy: 0.55, extinction: 1 },
  { energy: 0.3025, extinction: 0.3 },
  { energy: 0.1664, extinction: 0.09 },
];

/** 一格的渲染结果，每像素若干个 0–1 的数，行从上往下。 */
export interface RenderedCell {
  /** 光从右、上、后来时的亮度，加不透明度。 */
  readonly positive: Float32Array;
  /** 光从左、下、前来时的亮度，加不透明度。 */
  readonly negative: Float32Array;
  /** 到下一帧的位移（格宽，y 向下），加权重。 */
  readonly motion: Float32Array;
}

/** 取景框：贴图的一格对应立方体正中多大一块。跟着汽团放大，一格的像素才不浪费。 */
export interface Framing {
  readonly extent: number;
  readonly nextExtent: number;
}

export interface RenderOptions {
  readonly book: Flipbook;
  /** 把模拟的密度换算成每单位长度的光学厚度。 */
  readonly densityScale: number;
  readonly frameDuration: number;
}

export function renderSmoke(frame: SmokeFrame, framing: Framing, options: RenderOptions): RenderedCell {
  const width = options.book.cellSize;
  const volume = refineDensity(frame, framing.extent, options);
  const lit = accumulateLight(volume, width);
  const cell: RenderedCell = {
    positive: new Float32Array(width * width * 4),
    negative: new Float32Array(width * width * 4),
    motion: new Float32Array(width * width * 3),
  };
  for (let pixel = 0; pixel < width * width; pixel++) {
    const column = integrateColumn(volume, lit, width, pixel);
    const [right, left, up, down, front, back] = column.light;
    cell.positive.set([right, up, back, column.alpha], pixel * 4);
    cell.negative.set([left, down, front, column.alpha], pixel * 4);
    cell.motion.set(
      [...projectMotion(frame, framing, options, pixel, column.depth), column.alpha],
      pixel * 3,
    );
  }
  return cell;
}

interface Column {
  readonly alpha: number;
  readonly light: readonly number[];
  /** 看到的烟平均在第几层。 */
  readonly depth: number;
}

/** 从最前面一层往后看，累加每一层看得见的光。像素从左上角数起。 */
function integrateColumn(
  volume: Float32Array,
  lit: readonly Float32Array[],
  width: number,
  pixel: number,
): Column {
  const start = (pixel % width) + width * (width - 1 - ((pixel / width) | 0));
  const light = [0, 0, 0, 0, 0, 0];
  let transmittance = 1;
  let weight = 0;
  let depth = 0;
  for (let z = DEPTH - 1; z >= 0; z--) {
    const voxel = start + width * width * z;
    if (volume[voxel] <= 0) continue;
    const passed = Math.exp(-volume[voxel]);
    const seen = transmittance * (1 - passed);
    transmittance *= passed;
    weight += seen;
    depth += seen * z;
    for (let side = 0; side < 6; side++) light[side] += seen * lit[side][voxel];
  }
  const share = weight > 0 ? 1 / weight : 0;
  return {
    alpha: 1 - transmittance,
    light: light.map((value) => value * share),
    depth: weight > 0 ? depth * share : DEPTH / 2,
  };
}

/** 这个像素上的烟到下一帧在格子里移动多少：流动加上取景框变大造成的收缩。y 向下。 */
function projectMotion(
  frame: SmokeFrame,
  { extent, nextExtent }: Framing,
  { book, frameDuration }: RenderOptions,
  pixel: number,
  depth: number,
): [number, number] {
  const width = book.cellSize;
  const x = (pixel % width) + 0.5;
  const y = width - 0.5 - ((pixel / width) | 0);
  const at = [toGrid(x / width, extent, frame.size), toGrid(y / width, extent, frame.size)] as const;
  const z = toGrid((depth + 0.5) / DEPTH, extent, frame.size);
  const move = (axis: 0 | 1, position: number): number => {
    const travelled = trilinear(frame.velocity[axis], frame.size, at[0], at[1], z) * frameDuration;
    return ((position / width - 0.5) * extent + travelled) / nextExtent - (position / width - 0.5);
  };
  return [move(0, x), -move(1, y)];
}

/** 取景框里的 0–1 换算成网格坐标。 */
function toGrid(position: number, extent: number, size: number): number {
  const value = (0.5 + (position - 0.5) * extent) * size - 0.5;
  return Math.min(Math.max(value, 0), size - 1.001);
}

/** 放大到贴图的分辨率，并用跟着流动走的噪声把边缘咬碎。返回每层的光学厚度。 */
function refineDensity(frame: SmokeFrame, extent: number, options: RenderOptions): Float32Array {
  const { density, origin, size } = frame;
  const { cellSize: width, simulation } = options.book;
  const [originX, originY, originZ] = origin;
  const noise = new TilingNoise(simulation.seed + 1);
  const volume = new Float32Array(width * width * DEPTH);
  const thickness = (options.densityScale * extent) / DEPTH;
  let i = 0;
  for (let z = 0; z < DEPTH; z++) {
    const pz = toGrid((z + 0.5) / DEPTH, extent, size);
    for (let y = 0; y < width; y++) {
      const py = toGrid((y + 0.5) / width, extent, size);
      for (let x = 0; x < width; x++, i++) {
        const px = toGrid((x + 0.5) / width, extent, size);
        const coarse = trilinear(density, size, px, py, pz);
        if (coarse < 0.004) continue;
        const pattern = noise.fbm(
          trilinear(originX, size, px, py, pz) * DETAIL_FREQUENCY,
          trilinear(originY, size, px, py, pz) * DETAIL_FREQUENCY,
          trilinear(originZ, size, px, py, pz) * DETAIL_FREQUENCY,
        );
        // 越薄的地方咬掉得越多，厚的芯子只起伏一点
        const bite = simulation.detail * (0.5 + 0.5 * pattern);
        const torn = Math.max(coarse - bite * 0.4 * (1 - coarse * 0.6), 0) / (1 - bite * 0.3);
        // 格子边上必须是空的，否则会露出方形的边
        const dx = (x + 0.5) / width - 0.5;
        const dy = (y + 0.5) / width - 0.5;
        volume[i] = torn * thickness * smoothstep(0.49, 0.42, Math.sqrt(dx * dx + dy * dy));
      }
    }
  }
  return volume;
}

/** 六个方向各自照进来还剩多少光：沿轴做前缀和就是光学厚度。顺序：右左上下前后。 */
function accumulateLight(volume: Float32Array, width: number): Float32Array[] {
  const layer = width * width;
  // x、y 方向的一格比 z 方向的一层薄
  const lateral = DEPTH / width;
  const axes = [
    { stride: 1, count: width, scale: lateral },
    { stride: width, count: width, scale: lateral },
    { stride: layer, count: DEPTH, scale: 1 },
  ];
  return axes.flatMap(({ stride, count, scale }) => {
    const towards = new Float32Array(volume.length);
    const away = new Float32Array(volume.length);
    for (let start = 0; start < volume.length; start++) {
      if (((start / stride) | 0) % count !== 0) continue;
      sweep(volume, towards, start + stride * (count - 1), -stride, count, scale);
      sweep(volume, away, start, stride, count, scale);
    }
    return [towards, away];
  });
}

function sweep(
  volume: Float32Array,
  output: Float32Array,
  start: number,
  stride: number,
  count: number,
  scale: number,
): void {
  let depth = 0;
  for (let k = 0, i = start; k < count; k++, i += stride) {
    const own = volume[i] * scale;
    if (own > 0) output[i] = scattered(depth + own * 0.5);
    depth += own;
  }
}

function scattered(opticalDepth: number): number {
  let sum = 0;
  for (const { energy, extinction } of SCATTERING) sum += energy * Math.exp(-opticalDepth * extinction);
  return sum;
}
