import type { ContentLibrary, FrameContext, Random, RenderFeature, RenderGraph, World } from '#engine';
import { PREMULTIPLIED } from './blend.ts';
import type { RainProfile } from './config/rainProfile.ts';
import type { WaterProfile } from './config/waterProfile.ts';
import type { WaterRainQuality } from './quality.ts';
import { DripField } from './rain/dripField.ts';
import { drawDrips } from './rain/dripSprites.ts';
import { Precipitation } from './rain/precipitation.ts';
import { SeepField } from './rain/seepField.ts';
import { ShelterMap } from './rain/shelterMap.ts';
import { rainFrontAt } from './state/rainFront.ts';
import { WetDetail } from './state/wetDetail.ts';
import { WetState } from './state/wetState.ts';
import { drawCaustics } from './water/caustics.ts';
import { Wake } from './water/wake.ts';
import { WaterScene, type WaterBodyState } from './water/waterScene.ts';
import { WaterSurfacePass } from './water/waterSurface.ts';
import { WavePatches } from './water/wavePatches.ts';

export interface WaterRainOptions {
  readonly device: GPUDevice;
  readonly world: World;
  readonly content: ContentLibrary;
  readonly random: Random;
  readonly rain: RainProfile;
  readonly quality: WaterRainQuality;
}

/** 把水和雨的各部分按渲染阶段串起来。 */
export function createWaterRainFeature(options: WaterRainOptions): RenderFeature {
  const { device, rain, quality } = options;
  const wetState = new WetState(rain);
  const wetDetail = new WetDetail(device);
  const patches = new WavePatches(quality.patchSize, rain.rings, options.random);
  const scene = new WaterScene(options.world, options.content);
  const wake = new Wake(quality);
  const drips = new DripField(device, rain, quality);
  const seeps = new SeepField(device, rain);
  const shelter = new ShelterMap(device, rain.fallSpeed, quality);
  const surface = new WaterSurfacePass(device, quality);
  const precipitation = new Precipitation(rain, quality);

  const shareWater = (graph: RenderGraph, frame: FrameContext, body: WaterBodyState): void => {
    const water = body.profile;
    const { ambient, restless } = water.boil;
    const omen = wetState.omenAt(frame.weather, frame.time);
    const eye = frame.view.position;
    wake.register(graph, frame, water.wake, scene.pushes(eye, frame.weather.state.waterLevel, frame.dt), [
      drips,
      seeps,
    ]);
    const tiles = patches.tiles(water);
    const spots = scene.boilSpots(eye);
    graph.shared.waterSurface = {
      ...wake.uniforms(),
      ringTile: tiles.rings,
      swellTile: tiles.swell,
      boilTile: tiles.boil,
      ambientBoil: ambient + (restless - ambient) * omen,
      filmCoverage: water.film.coverage,
      filmDamping: water.film.damping,
      ...gustUniforms(water),
      lee: body.lee,
      boilSpotCount: spots.length,
      boilSpots: spots.flat(),
    };
    drawCaustics(graph, water, quality);
  };

  return {
    name: 'water-rain',
    reset: () => {
      for (const part of [patches, scene, wake, shelter, drips]) part.reset();
    },
    rehearse: (graph, frame) => {
      drips.update(1); // 下一帧开头会按天气重设
      if (scene.body) wake.rehearse(graph, [drips, seeps]);
      drawDrips(drips, graph, frame, PREMULTIPLIED);
      precipitation.draw(graph, frame);
    },
    stages: {
      simulate: (graph, frame) => {
        const body = scene.body;
        const water = body?.profile;
        graph.shared.rainFront = rainFrontAt(frame.weather, frame.time, rain.wall);
        const levels = wetState.at(frame.weather, frame.time);
        wetDetail.register(graph);
        drips.update(levels.runoff);
        seeps.update(options.world);
        patches.register(graph, water, frame.time, frame.weather.state.rain, levels.agitation);
        graph.shared.wetSurface = {
          puddles: Math.max(levels.puddles, rain.wet.standing),
          stains: levels.stains,
          ringTile: patches.tiles(water).rings,
          waterline: rain.wet.waterline,
        };
        if (body) shareWater(graph, frame, body);
      },
      shadows: (graph, frame) => shelter.register(graph, frame, drips),
      water: (graph, frame) => {
        const water = scene.body?.profile;
        if (water) surface.register(graph, frame, water, scene.gleams(frame.view.position));
      },
      transparent: (graph, frame) => {
        drawDrips(drips, graph, frame, PREMULTIPLIED);
        seeps.draw(graph, frame);
        precipitation.register(graph, frame);
      },
    },
  };
}

/** 条纹的两根轴：顺风的除以长，横着的除以宽，点乘出来直接是花纹坐标。 */
function gustUniforms({ swell, gusts }: WaterProfile): Record<string, number | readonly number[]> {
  const heading = (swell.heading * Math.PI) / 180;
  const [x, z] = [Math.cos(heading), Math.sin(heading)];
  const [length, width] = gusts.size;
  return {
    gustAlong: [x / length, z / length],
    gustAcross: [-z / width, x / width],
    gustStrength: gusts.strength,
  };
}
