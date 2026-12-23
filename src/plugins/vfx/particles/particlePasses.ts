import type { FrameContext, GraphBuffer, RenderGraph, ShaderRef } from '#engine';
import type { EmitterFrame } from '../emitters/emitterPool.ts';
import type { SimulationStep } from '../emitters/simulationPlan.ts';
import type { VfxQuality } from '../quality.ts';
import type { FlipbookTextures } from '../textures/flipbookTextures.ts';
import { HAZE_DRAW_OFFSET, MAIN_DRAW_OFFSET, type ParticleBuffers } from './particleBuffers.ts';
import { addSortPasses } from './radixSort.ts';
import type { SteamGrid } from './steamGrid.ts';

const SHADERS = 'plugins/vfx/shaders';
const BLOCK_SIZE = 64;

/** 颜色已预乘：不透明度为 0 时是纯加光，为 1 时完全盖住。 */
const PREMULTIPLIED: GPUBlendState = {
  color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
  alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
};

/** 推进粒子，再把汽的浓度撒进网格给雾和受光用。 */
export function addSimulationPasses(
  graph: RenderGraph,
  frame: FrameContext,
  buffers: ParticleBuffers,
  grid: SteamGrid,
  emitters: EmitterFrame,
  steps: readonly SimulationStep[],
): void {
  const { layers, particles, blocks } = buffers;
  const groups = [emitters.blockCount, 1, 1] as const;
  // 空跑的那几步排在当前时刻之前，涡的相位才连得上
  let time = frame.time - steps.reduce((sum, { dt }) => sum + dt, 0);
  if (emitters.blockCount > 0) {
    steps.forEach(({ dt }, index) => {
      time += dt;
      graph.compute({
        name: 'vfx.simulate',
        shader: { path: `${SHADERS}/simulate.wgsl` },
        bindings: {
          step: { dt, time },
          emitters: buffers.emittersAt(index, emitters),
          layers,
          blocks,
          particles,
        },
        dispatch: { groups },
      });
    });
  }
  grid.place(graph, frame);
  if (emitters.blockCount > 0) {
    graph.compute({
      name: 'vfx.steamSplat',
      shader: { path: `${SHADERS}/steam_splat.wgsl` },
      bindings: { layers, blocks, particles, cells: grid.cells },
      dispatch: { groups },
    });
  }
  grid.resolve(graph);
}

export interface DrawInputs {
  readonly buffers: ParticleBuffers;
  readonly flipbookTextures: FlipbookTextures;
  readonly flipbookTable: Float32Array;
  readonly quality: VfxQuality;
  readonly blockCount: number;
  readonly lampScattering: number;
  /** 场上有没有热气；没有就不用复制画面。 */
  readonly hasHaze: boolean;
}

/** 剔除、受光、排序，然后画热气和其余粒子。 */
export function addDrawPasses(graph: RenderGraph, frame: FrameContext, inputs: DrawInputs): void {
  const { buffers, blockCount, quality, hasHaze, lampScattering } = inputs;
  if (blockCount === 0) return;
  const { layers, particles, particleLights, blocks, drawArguments } = buffers;
  const count = blockCount * BLOCK_SIZE;
  const order = graph.buffer('vfx.order', count * 4);
  graph.compute({
    name: 'vfx.prepareDraw',
    shader: {
      path: `${SHADERS}/prepare_draw.wgsl`,
      defines: { SHADOW_SAMPLES: '1u', VOLUME_SAMPLES: `${quality.particleShadowSamples}u` },
    },
    bindings: {
      layers,
      blocks,
      particles,
      particleLights,
      drawArguments,
      order,
      lighting: { lampScattering },
    },
    dispatch: { groups: [blockCount, 1, 1] },
  });
  addSortPasses(graph, order, count);

  if (hasHaze) drawHaze(graph, frame, buffers, order);
  const shader: ShaderRef = { path: `${SHADERS}/particles.wgsl`, defines: { SHADOW_SAMPLES: '4u' } };
  graph.raster({
    name: 'vfx.particles',
    shader,
    bindings: {
      layers,
      particles,
      particleLights,
      order,
      flipbookLight: graph.external('vfx.flipbookLight', inputs.flipbookTextures.light),
      flipbookMotion: graph.external('vfx.flipbookMotion', inputs.flipbookTextures.motion),
      flipbooks: { books: inputs.flipbookTable },
    },
    color: [{ target: frame.targets.hdr }],
    draw: ({ encoder, setPipeline }) => {
      setPipeline({ shader, blend: PREMULTIPLIED });
      encoder.drawIndirect(drawArguments, MAIN_DRAW_OFFSET);
    },
  });
}

function drawHaze(
  graph: RenderGraph,
  frame: FrameContext,
  { layers, particles, particleLights, drawArguments }: ParticleBuffers,
  order: GraphBuffer,
): void {
  const background = graph.copy('vfx.hazeBackground', frame.targets.hdr);
  const shader: ShaderRef = { path: `${SHADERS}/haze.wgsl` };
  graph.raster({
    name: 'vfx.haze',
    shader,
    bindings: { layers, particles, particleLights, order, background },
    color: [{ target: frame.targets.hdr }],
    draw: ({ encoder, setPipeline }) => {
      setPipeline({ shader, blend: PREMULTIPLIED });
      encoder.drawIndirect(drawArguments, HAZE_DRAW_OFFSET);
    },
  });
}
