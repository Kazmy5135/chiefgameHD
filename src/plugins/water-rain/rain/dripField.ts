import type { Bindings, RenderGraph } from '#engine';
import type { RainProfile } from '../config/rainProfile.ts';
import type { WaterRainQuality } from '../quality.ts';
import {
  drawDripSprites,
  DROPS_PER_SITE,
  SITE_BYTES,
  type DripEmitter,
  type DripPass,
} from './dripSprites.ts';

/** 两份间接绘制参数：先是每滴一片，再是每处一片；与 rain/place_drips.wgsl 相同。 */
const DRAW_ARGUMENT_BYTES = 32;
const PER_SITE_OFFSET = 16;
/** 檐口水量小于这个值就一滴都看不到了。 */
const DRY = 0.01;
/** 同 rain/find_eaves.wgsl：隔一个纹素看一次，每组 8×8。 */
const TEXELS_PER_GROUP = 16;

/** 檐口滴水。滴水点在显卡上从挡雨深度图里找出来，深度图没重画就沿用上次的。 */
export class DripField implements DripEmitter {
  private readonly capacity: number;
  private readonly sites: GPUBuffer;
  private readonly drawArguments: GPUBuffer;
  /** 挡雨深度图横竖各分成多少组来找檐口。 */
  private readonly groups: number;
  private rain: RainProfile | undefined;
  private runoff = 0;
  /** 缓冲里有没有这个场景的滴水点；换场景后第一帧还没有。 */
  private isCollected = false;

  constructor(device: GPUDevice, quality: WaterRainQuality) {
    this.capacity = quality.dripSites;
    this.groups = Math.ceil(quality.shelterSize / TEXELS_PER_GROUP);
    this.sites = device.createBuffer({
      label: 'rain.dripSites',
      size: this.capacity * SITE_BYTES,
      usage: GPUBufferUsage.STORAGE,
    });
    this.drawArguments = device.createBuffer({
      label: 'rain.dripDraw',
      size: DRAW_ARGUMENT_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT,
    });
  }

  reset(): void {
    this.isCollected = false;
  }

  /** 每帧开头设好雨的长相和檐口此刻的水量，0–1。 */
  update(rain: RainProfile, runoff: number): void {
    this.rain = rain;
    this.runoff = runoff;
  }

  /** 挡雨深度图重画之后调用。 */
  collect(graph: RenderGraph, { drips }: RainProfile): void {
    const { groups, sites, drawArguments } = this;
    this.isCollected = true;
    const counts = graph.buffer('rain.dripCounts', groups * groups * 4);
    const starts = graph.buffer('rain.dripStarts', groups * groups * 4);
    const collect = {
      capacity: this.capacity,
      groups,
      dropsPerSite: DROPS_PER_SITE,
      minimumDrop: drips.minimumDrop,
    };
    const step = (shader: string, bindings: Bindings, size: readonly [number, number, number]): void =>
      graph.compute({
        name: 'rain.collectDrips',
        shader: { path: `plugins/water-rain/shaders/rain/${shader}.wgsl` },
        bindings: { collect, ...bindings },
        dispatch: { groups: size },
      });
    step('count_drips', { counts }, [groups, groups, 1]);
    step('place_drips', { counts, starts, drawArguments }, [1, 1, 1]);
    step('write_drips', { starts, sites }, [groups, groups, 1]);
  }

  drawSprites(graph: RenderGraph, pass: DripPass): void {
    const { sites, runoff, drawArguments, rain } = this;
    if (!rain || runoff < DRY || !this.isCollected) return;
    const draw = (encoder: GPURenderPassEncoder, perSite: boolean): void =>
      encoder.drawIndirect(drawArguments, perSite ? PER_SITE_OFFSET : 0);
    drawDripSprites(graph, rain, { sites, runoff, draw }, pass);
  }
}
