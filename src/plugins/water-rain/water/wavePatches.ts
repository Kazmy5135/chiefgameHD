import type { GraphTextureView, Random, RenderGraph } from '#engine';
import type { RainProfile } from '../config/rainProfile.ts';
import type { WaterProfile } from '../config/waterProfile.ts';
import { buildMips, mipCount } from '../mips.ts';
import { buildWaves, packWaves, type Wave } from './waveSpectrum.ts';

/** 各图案一块多大，米。都是起伏图案的整数分之一，焦散才能一起平铺。 */
export const RING_REPEAT = 4;
const BOIL_REPEAT = 2;
/** 层号，与 lib/patches.wgsl 一致。 */
const LAYER = { rings: 0, swell: 1, boil: 2, cover: 3 } as const;
const RING_LAYERS = 4;
/** 同 simulate/rings.wgsl 的 RingDrop。 */
const RING_DROP_BYTES = 16;

export interface PatchTiles {
  readonly rings: number;
  readonly swell: number;
  readonly boil: number;
}

export function patchTiles(swell: number): PatchTiles {
  return { rings: swell / RING_REPEAT, swell, boil: swell / BOIL_REPEAT };
}

/** 没有水面时，积水上的雨圈仍要画，用这个大小。 */
const DEFAULT_SWELL_TILE = 9.6;

/** 这一刻的波纹长什么样。 */
export interface PatchLook {
  readonly water: WaterProfile | undefined;
  readonly rings: RainProfile['rings'];
  /** 雨多大，0–1。 */
  readonly rain: number;
  /** 水面的骚动，0–1。 */
  readonly agitation: number;
}

/** 每帧重画的可平铺波纹图案。 */
export class WavePatches {
  private readonly size: number;
  private readonly random: Random;
  private waves: { readonly profile: WaterProfile; readonly list: readonly Wave[] } | undefined;

  constructor(size: number, random: Random) {
    this.size = size;
    this.random = random;
  }

  /** 随机数回到开头，波浪也跟着重排，每次加载才一样。 */
  reset(): void {
    this.waves = undefined;
  }

  tiles(water: WaterProfile | undefined): PatchTiles {
    return patchTiles(water?.swell.tile ?? DEFAULT_SWELL_TILE);
  }

  register(graph: RenderGraph, look: PatchLook, time: number): void {
    const { water, agitation } = look;
    const patches = graph.texture('water.patches', {
      format: 'rgba16float',
      size: [this.size, this.size],
      layers: water ? 4 : 1,
      mips: mipCount(this.size),
    });
    const layer = (index: number): GraphTextureView => patches.view({ mip: 0, layer: index });
    const groups: [number, number, number] = [this.size / 8, this.size / 8, 1];
    const rings = ringParams(look.rings, this.tiles(water).rings, time, look.rain);
    const dropCount = rings.cells ** 2 * rings.layers;
    const drops = graph.buffer('water.ringDrops', dropCount * RING_DROP_BYTES);
    graph.compute({
      name: 'water.rings',
      shader: { path: 'plugins/water-rain/shaders/simulate/ring_drops.wgsl' },
      bindings: { rings, drops },
      dispatch: { groups: [Math.ceil(dropCount / 64), 1, 1] },
    });
    graph.compute({
      name: 'water.rings',
      shader: { path: 'plugins/water-rain/shaders/simulate/patch_rings.wgsl' },
      bindings: { output: layer(LAYER.rings), rings, drops },
      dispatch: { groups },
    });
    if (water) {
      const { slope, tile } = water.swell;
      const waves = packWaves(this.wavesFor(water), time, slope, agitation);
      graph.compute({
        name: 'water.swell',
        shader: { path: 'plugins/water-rain/shaders/simulate/patch_swell.wgsl' },
        bindings: { output: layer(LAYER.swell), swell: { tile, waves } },
        dispatch: { groups },
      });
      const [bubbleMin, bubbleMax] = water.boil.bubbleRadius;
      const { domeHeight } = water.boil;
      graph.compute({
        name: 'water.boil',
        shader: { path: 'plugins/water-rain/shaders/simulate/patch_boil.wgsl' },
        bindings: {
          output: layer(LAYER.boil),
          cover: layer(LAYER.cover),
          boil: { tile: this.tiles(water).boil, time, domeHeight, bubbleMin, bubbleMax },
        },
        dispatch: { groups },
      });
    }
    buildMips(graph, 'water.patchMips', patches);
    graph.shared.waterPatches = patches;
  }

  private wavesFor(profile: WaterProfile): readonly Wave[] {
    if (this.waves?.profile !== profile)
      this.waves = { profile, list: buildWaves(profile.swell, this.random) };
    return this.waves.list;
  }
}

/** 同 simulate/rings.wgsl 的 Rings。 */
type RingParams = Readonly<
  Record<'tile' | 'cells' | 'layers' | 'time' | 'rain' | keyof Omit<RainProfile['rings'], 'density'>, number>
>;

/** 由「每平方米每秒几滴」换算成每层分几格；一格刚好装得下一圈波，只用查相邻的格子。 */
export function ringParams(
  rings: RainProfile['rings'],
  tile: number,
  time: number,
  rain: number,
): RingParams {
  const reach = rings.speed * rings.lifetime + rings.wavelength;
  const largest = Math.max(1, Math.floor(tile / reach));
  // 水面把图案转个角度又叠了一份，这里只画一半的雨。
  const perCell = (rings.density / 2) * rings.lifetime * (tile / largest) ** 2;
  const layers = Math.max(RING_LAYERS, Math.min(8, Math.ceil(perCell)));
  return {
    tile,
    cells: largest,
    layers,
    time,
    rain: rain * Math.min(1, perCell / layers),
    speed: rings.speed,
    lifetime: rings.lifetime,
    amplitude: rings.amplitude,
    wavelength: rings.wavelength,
  };
}
