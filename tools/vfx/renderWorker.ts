import { parentPort, workerData } from 'node:worker_threads';
import { fillEmpty, shrink } from './atlas.ts';
import { encodeBc7 } from '../textures/bc7.ts';
import { renderSmoke, type Framing, type RenderOptions } from './renderSmoke.ts';
import type { SmokeFrame } from './smokeSimulation.ts';

export interface RenderJob {
  readonly index: number;
  readonly frame: SmokeFrame;
  readonly framing: Framing;
}

export interface RenderSettings extends RenderOptions {
  readonly motionCell: number;
  readonly mips: number;
}

/** 一格的结果，已压成 BC7。 */
export interface RenderResult {
  readonly index: number;
  /** 从大到小各级 mip。 */
  readonly positive: readonly Uint8Array[];
  readonly negative: readonly Uint8Array[];
  readonly motion: Uint8Array;
  /** 帧间最大位移，格宽。 */
  readonly fastest: number;
}

const settings = workerData as RenderSettings;

parentPort!.on('message', ({ index, frame, framing }: RenderJob) => {
  const cell = renderSmoke(frame, framing, settings);
  const { cellSize, motionScale } = settings.book;
  const { motionCell } = settings;
  const motion = fillEmpty(shrink(cell.motion, cellSize, motionCell), motionCell, 3);
  const result: RenderResult = {
    index,
    positive: encodeMips(cell.positive, cellSize),
    negative: encodeMips(cell.negative, cellSize),
    motion: encodeMotion(motion, motionCell, motionScale),
    fastest: fastestIn(motion),
  };
  parentPort!.postMessage(result);
});

/** 每格单独缩小，相邻两帧不会在小尺寸上混到一起；透明处填上附近的颜色，边上不会发黑。 */
function encodeMips(pixels: Float32Array, width: number): Uint8Array[] {
  return Array.from({ length: settings.mips }, (_, mip) => {
    const size = width >> mip;
    const filled = fillEmpty(mip === 0 ? pixels : shrink(pixels, width, size), size, 4);
    return encodeBc7(
      filled.map((value) => Math.min(Math.max(value, 0), 1) * 255),
      size,
      size,
    );
  });
}

function fastestIn(motion: Float32Array): number {
  let fastest = 0;
  for (let i = 0; i < motion.length; i += 3) {
    if (motion[i + 2] > 0.02) fastest = Math.max(fastest, Math.abs(motion[i]), Math.abs(motion[i + 1]));
  }
  return fastest;
}

/** 位移的 -scale 到 scale 映射到 0–255。 */
function encodeMotion(motion: Float32Array, width: number, scale: number): Uint8Array {
  const pixels = new Float32Array(width * width * 4);
  const encode = (value: number): number => Math.min(Math.max(0.5 + (0.5 * value) / scale, 0), 1) * 255;
  for (let i = 0; i < width * width; i++) {
    pixels.set([encode(motion[i * 3]), encode(motion[i * 3 + 1]), 0, 255], i * 4);
  }
  return encodeBc7(pixels, width, width);
}
