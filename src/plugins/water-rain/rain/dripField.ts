import type { Bindings, ColorTarget, DepthTarget, FrameContext, RenderGraph } from '#engine';
import type { RainProfile } from '../config/rainProfile.ts';
import { DROPLET_DEFINES, type WaterRainQuality } from '../quality.ts';

/** 与 lib/drips.wgsl 相同。 */
const DROPS_PER_SITE = 4;
const SITE_BYTES = 32;
/** 两份间接绘制参数：先是每滴一片，再是每处一片；与 rain/place_drips.wgsl 相同。 */
const DRAW_ARGUMENT_BYTES = 32;
const PER_SITE_OFFSET = 16;
/** 檐口水量小于这个值就一滴都看不到了。 */
const DRY = 0.01;
/** 同 rain/find_eaves.wgsl：隔一个纹素看一次，每组 8×8。 */
const TEXELS_PER_GROUP = 16;

/** 檐口滴水。滴水点在显卡上从挡雨深度图里找出来，深度图没重画就沿用上次的。 */
export class DripField {
  private readonly profile: RainProfile;
  private readonly capacity: number;
  private readonly sites: GPUBuffer;
  private readonly drawArguments: GPUBuffer;
  /** 挡雨深度图横竖各分成多少组来找檐口。 */
  private readonly groups: number;
  private runoff = 0;
  /** 缓冲里有没有这个场景的滴水点；换场景后第一帧还没有。 */
  private isCollected = false;

  constructor(device: GPUDevice, profile: RainProfile, quality: WaterRainQuality) {
    this.profile = profile;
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

  /** 每帧开头设好檐口此刻的水量，0–1。 */
  update(runoff: number): void {
    this.runoff = runoff;
  }

  /** 挡雨深度图重画之后调用。 */
  collect(graph: RenderGraph): void {
    const { groups, sites, drawArguments } = this;
    this.isCollected = true;
    const counts = graph.buffer('rain.dripCounts', groups * groups * 4);
    const starts = graph.buffer('rain.dripStarts', groups * groups * 4);
    const collect = {
      capacity: this.capacity,
      groups,
      dropsPerSite: DROPS_PER_SITE,
      minimumDrop: this.profile.drips.minimumDrop,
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

  /** 给每一滴（或每一处）画一个方片；shader 决定画的是水珠、水帘、水花还是水面受力。 */
  drawSprites(graph: RenderGraph, pass: DripPass): void {
    if (this.runoff < DRY || !this.isCollected) return;
    const { drips, splashes, streaks } = this.profile;
    const shader = { path: `plugins/water-rain/shaders/${pass.shader}`, defines: DROPLET_DEFINES };
    graph.raster({
      name: pass.name,
      shader,
      bindings: {
        dripSites: this.sites,
        dripLook: {
          runoff: this.runoff,
          rate: drips.rate,
          width: drips.width,
          shutter: streaks.shutter,
          color: streaks.color,
          brightness: drips.brightness,
          splashSize: splashes.water,
          fallSpacing: drips.falls.spacing,
          fallWidth: drips.falls.width,
          streamWidth: drips.streamWidth,
        },
        ...pass.bindings,
      },
      color: [pass.color],
      depth: pass.depth,
      draw: ({ encoder, setPipeline }) => {
        setPipeline({ shader, blend: pass.blend, depth: { write: false }, topology: 'triangle-strip' });
        encoder.drawIndirect(this.drawArguments, pass.perSite ? PER_SITE_OFFSET : 0);
      },
    });
  }

  /** 水帘、水珠和落地的水花。 */
  draw(graph: RenderGraph, frame: FrameContext, blend: GPUBlendState): void {
    const target = { color: { target: frame.targets.hdr }, depth: { target: frame.targets.depth }, blend };
    this.drawSprites(graph, { name: 'rain.streams', shader: 'rain/streams.wgsl', perSite: true, ...target });
    this.drawSprites(graph, { name: 'rain.drips', shader: 'rain/drips.wgsl', ...target });
    this.drawSprites(graph, { name: 'rain.dripSplashes', shader: 'rain/drip_splashes.wgsl', ...target });
  }
}

export interface DripPass {
  readonly name: string;
  /** 从本插件的 shaders/ 算起。 */
  readonly shader: string;
  readonly blend: GPUBlendState;
  readonly color: ColorTarget;
  readonly depth?: DepthTarget;
  readonly bindings?: Bindings;
  /** 每处滴水点画一片，而不是每滴一片。 */
  readonly perSite?: boolean;
}
