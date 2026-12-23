import type { FrameContext, RenderFeature, RenderGraph } from '#engine';
import type { EffectLibrary } from './effects/effectLibrary.ts';
import { EmitterPool, type EmitterFrame } from './emitters/emitterPool.ts';
import { planSteps } from './emitters/simulationPlan.ts';
import type { Atmosphere } from './fog/atmosphere.ts';
import { addFogPasses } from './fog/fogPasses.ts';
import { ParticleBuffers } from './particles/particleBuffers.ts';
import { addDrawPasses, addSimulationPasses } from './particles/particlePasses.ts';
import { SteamGrid } from './particles/steamGrid.ts';
import type { VfxQuality } from './quality.ts';
import { flipbookTable, type Flipbook } from './textures/flipbook.ts';
import type { FlipbookTextures } from './textures/flipbookTextures.ts';
import { NoiseVolumes } from './textures/noiseVolumes.ts';

export interface VfxResources {
  readonly library: EffectLibrary;
  readonly flipbooks: readonly Flipbook[];
  readonly flipbookTextures: FlipbookTextures;
  readonly atmosphere: Atmosphere;
  readonly quality: VfxQuality;
}

/**
 * volumetrics：推进粒子 → 汽的浓度网格 → 体素雾
 * transparent：粒子受光、排序、绘制
 * 模拟不放在 simulate 阶段，是因为碰撞要读这一帧的深度和法线。
 */
export function createVfxFeature(device: GPUDevice, resources: VfxResources): RenderFeature {
  const { library, flipbooks, flipbookTextures, atmosphere, quality } = resources;
  const pool = new EmitterPool(library, quality.particleCapacity, quality.particleDensity);
  const layers = library.createBuffer(device, flipbooks);
  const buffers = new ParticleBuffers(device, layers, quality.particleCapacity);
  const grid = new SteamGrid(device);
  const noise = new NoiseVolumes(device);
  const table = flipbookTable(flipbooks);
  let emitters: EmitterFrame | undefined;

  const volumetrics = (graph: RenderGraph, frame: FrameContext): void => {
    const steps = planSteps(frame.dt, pool.sync(frame.world, frame.weather, frame.dt));
    emitters = pool.advance(steps, frame.weather.state);
    buffers.upload(emitters);
    noise.share(graph);
    addSimulationPasses(graph, frame, buffers, grid, emitters, steps);
    addFogPasses(graph, frame, quality, atmosphere);
  };

  const transparent = (graph: RenderGraph, frame: FrameContext): void => {
    if (!emitters) throw new Error('vfx：transparent 之前应该先跑 volumetrics');
    addDrawPasses(graph, frame, {
      buffers,
      flipbookTextures,
      flipbookTable: table,
      quality,
      blockCount: emitters.blockCount,
      hasHaze: pool.has('haze'),
    });
  };
  return { name: 'vfx', stages: { volumetrics, transparent } };
}
