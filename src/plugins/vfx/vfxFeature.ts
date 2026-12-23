import type { FrameContext, RenderFeature, RenderGraph } from '#engine';
import type { EffectLibrary } from './effects/effectLibrary.ts';
import { EmitterPool, type EmitterFrame } from './emitters/emitterPool.ts';
import { planSteps } from './emitters/simulationPlan.ts';
import { AirTravel } from './fog/airTravel.ts';
import type { Atmosphere } from './fog/atmosphere.ts';
import { addFogPasses } from './fog/fogPasses.ts';
import { LensTimeline } from './lens/lensEffect.ts';
import { addLensPass } from './lens/lensPass.ts';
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

/** 只为编管线：假装场上有一个发射器。 */
const SOLE_EMITTER: EmitterFrame = {
  blockCount: 1,
  blocks: new ArrayBuffer(0),
  emitters: new ArrayBuffer(0),
  emitterStride: 256,
};

/**
 * volumetrics：推进粒子 → 汽的浓度网格 → 体素雾
 * transparent：粒子受光、排序、绘制，最后是糊在镜头上的东西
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
  const air = new AirTravel();
  const lens = new LensTimeline();
  let emitters: EmitterFrame | undefined;

  const volumetrics = (graph: RenderGraph, frame: FrameContext): void => {
    const steps = planSteps(frame.dt, pool.sync(frame.world, frame.weather, frame.dt));
    emitters = pool.advance(steps, frame.weather.state);
    buffers.upload(emitters);
    noise.share(graph);
    addSimulationPasses(graph, frame, buffers, grid, emitters, steps);
    const travel = air.advance(frame.weather.state.wind, frame.dt);
    addFogPasses(graph, frame, { quality, atmosphere, travel });
  };

  const transparent = (graph: RenderGraph, frame: FrameContext): void => {
    if (!emitters) throw new Error('vfx：transparent 之前应该先跑 volumetrics');
    draw(graph, frame, emitters.blockCount, pool.has('haze'));
    addLensPass(graph, frame, lens.advance(frame.world, frame.dt));
  };

  const draw = (graph: RenderGraph, frame: FrameContext, blockCount: number, hasHaze: boolean): void => {
    addDrawPasses(graph, frame, {
      buffers,
      flipbookTextures,
      flipbookTable: table,
      quality,
      blockCount,
      lampScattering: atmosphere.lampScattering,
      hasHaze,
    });
  };

  /** 场上什么都没有时不登记的：粒子的全部 pass、热气、镜头上的东西。 */
  const rehearse = (graph: RenderGraph, frame: FrameContext): void => {
    noise.share(graph);
    addSimulationPasses(graph, frame, buffers, grid, SOLE_EMITTER, [{ dt: frame.dt, isWarmup: false }]);
    draw(graph, frame, SOLE_EMITTER.blockCount, true);
    addLensPass(graph, frame, { ink: 0, scald: 0 });
  };
  const reset = (): void => {
    pool.reset();
    buffers.clear();
    air.reset();
    lens.reset();
    emitters = undefined;
  };
  return { name: 'vfx', stages: { volumetrics, transparent }, rehearse, reset };
}
