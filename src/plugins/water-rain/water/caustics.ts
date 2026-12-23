import type { RenderGraph } from '#engine';
import { ADDITIVE } from '../blend.ts';
import type { WaterProfile } from '../config/waterProfile.ts';
import { buildMips, mipCount } from '../mips.ts';
import type { WaterRainQuality } from '../quality.ts';
import { RING_REPEAT } from './wavePatches.ts';

const SHADER = { path: 'plugins/water-rain/shaders/water/caustics.wgsl' };

/** 画这一帧的光纹图，交给水下、檐底和铜壁共用。 */
export function drawCaustics(graph: RenderGraph, water: WaterProfile, quality: WaterRainQuality): void {
  const { causticsSize: size, causticsGrid: grid } = quality;
  const caustics = graph.texture('water.caustics', {
    format: 'rg16float',
    size: [size, size],
    mips: mipCount(size),
  });
  const mesh = { focus: water.caustics.focus, tile: water.swell.tile, grid, ringRepeat: RING_REPEAT, size };
  graph.raster({
    name: 'water.caustics',
    shader: SHADER,
    bindings: { mesh },
    color: [{ target: caustics.view({ mip: 0 }), clear: { r: 0, g: 0, b: 0, a: 0 } }],
    draw: ({ encoder, setPipeline }) => {
      setPipeline({ shader: SHADER, blend: ADDITIVE });
      encoder.draw(grid * grid * 6, 2);
    },
  });
  buildMips(graph, 'water.causticMips', caustics);
  graph.shared.waterCaustics = caustics;
}

/** 着色器里查光纹要的（近焦，远焦，图案边长）。 */
export function causticFocus({ caustics, swell }: WaterProfile): readonly [number, number, number] {
  return [...caustics.focus, swell.tile];
}
