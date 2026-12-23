import { gameState } from '#game';
import type { ContentLibrary, FrameContext, Random, RenderFeature, RenderGraph, World } from '#engine';
import { PREMULTIPLIED } from './blend.ts';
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
import { WavePatches, type PatchTiles } from './water/wavePatches.ts';

export interface WaterRainOptions {
  readonly device: GPUDevice;
  readonly world: World;
  readonly content: ContentLibrary;
  readonly random: Random;
  readonly quality: WaterRainQuality;
}

/** 把水和雨的各部分按渲染阶段串起来。 */
export function createWaterRainFeature(options: WaterRainOptions): RenderFeature {
  const { device, quality } = options;
  const wetState = new WetState();
  const wetDetail = new WetDetail(device);
  const patches = new WavePatches(quality.patchSize, options.random);
  const scene = new WaterScene(options.world, options.content);
  const wake = new Wake(quality);
  const drips = new DripField(device, quality);
  const seeps = new SeepField(device);
  const shelter = new ShelterMap(device, quality);
  const surface = new WaterSurfacePass(device, quality);
  const precipitation = new Precipitation(quality);

  const shareWater = (graph: RenderGraph, frame: FrameContext, body: WaterBodyState): void => {
    const water = body.profile;
    const { ambient, restless } = water.boil;
    const omen = wetState.omenAt(scene.rain, frame.weather, frame.time);
    const eye = frame.view.position;
    wake.register(graph, frame, water.wake, scene.pushes(eye, frame.levels.water, frame.dt), [drips, seeps]);
    graph.shared.waterSurface = {
      ...wake.uniforms(),
      ...surfaceUniforms(body, patches.tiles(water), scene.boilSpots(eye)),
      ambientBoil: ambient + (restless - ambient) * omen,
    };
    drawCaustics(graph, water, quality);
  };

  return {
    name: 'water-rain',
    reset: () => {
      for (const part of [patches, scene, wake, shelter, drips]) part.reset();
    },
    rehearse: (graph, frame) => {
      const { rain } = scene;
      drips.update(rain, 1); // 下一帧开头会按天气重设
      if (scene.body) wake.rehearse(graph, [drips, seeps]);
      drawDrips(drips, graph, frame, PREMULTIPLIED, graph.copy('rain.background', frame.targets.hdr));
      precipitation.draw(graph, frame, rain);
    },
    stages: {
      simulate: (graph, frame) => {
        const { body, rain } = scene;
        const water = body?.profile;
        graph.shared.rainFront = {
          ...rainFrontAt(frame.weather, frame.time, rain.wall),
          dryPatch: dryPatchIn(options.world),
        };
        const levels = wetState.at(rain, frame.weather, frame.time);
        wetDetail.register(graph);
        drips.update(rain, levels.runoff);
        seeps.update(options.world, rain);
        const look = {
          water,
          rings: rain.rings,
          rain: frame.weather.state.rain,
          agitation: levels.agitation,
        };
        patches.register(graph, look, frame.time);
        graph.shared.wetSurface = {
          puddles: Math.max(levels.puddles, rain.wet.standing),
          stains: levels.stains,
          ringTile: patches.tiles(water).rings,
          waterline: rain.wet.waterline,
        };
        if (body) shareWater(graph, frame, body);
      },
      shadows: (graph, frame) => shelter.register(graph, frame, scene.rain, drips),
      water: (graph, frame) => {
        const water = scene.body?.profile;
        if (water) surface.register(graph, frame, water, scene.gleams(frame.view.position));
      },
      transparent: (graph, frame) => {
        const background = graph.copy('rain.background', frame.targets.hdr);
        drawDrips(drips, graph, frame, PREMULTIPLIED, background);
        seeps.draw(graph, frame, background);
        precipitation.register(graph, frame, scene.rain);
      },
    },
  };
}

/** 旧王瘫在地上时身下淋不到雨的圆：x、z、半径。 */
function dryPatchIn(world: World): readonly number[] {
  const patch = gameState(world)?.boss?.dryPatch;
  return patch ? [patch.center[0], patch.center[2], patch.radius] : [0, 0, 0];
}

function surfaceUniforms(
  { profile, lee }: WaterBodyState,
  tiles: PatchTiles,
  spots: readonly number[][],
): Record<string, number | readonly number[]> {
  return {
    ringTile: tiles.rings,
    swellTile: tiles.swell,
    boilTile: tiles.boil,
    filmCoverage: profile.film.coverage,
    filmDamping: profile.film.damping,
    ...gustUniforms(profile),
    lee,
    boilSpotCount: spots.length,
    boilSpots: spots.flat(),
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
