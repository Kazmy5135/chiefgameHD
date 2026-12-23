import type { Bindings, ColorTarget, DepthTarget, FrameContext, RenderGraph } from '#engine';
import type { RainProfile } from '../config/rainProfile.ts';
import { DROPLET_DEFINES, type WaterRainQuality } from '../quality.ts';

/** 与 lib/drips.wgsl 相同。 */
const DROPS_PER_SITE = 4;
const SITE_BYTES = 32;
const DRAW_ARGUMENT_BYTES = 16;
/** 檐口水量小于这个值就一滴都看不到了。 */
const DRY = 0.01;
/** 同 collect_drips.wgsl：隔一个纹素看一次，每组 8×8。 */
const TEXELS_PER_GROUP = 16;

/** 檐口滴水。滴水点在显卡上从挡雨深度图里找出来，深度图没重画就沿用上次的。 */
export class DripField {
  private readonly profile: RainProfile;
  private readonly capacity: number;
  private readonly sites: GPUBuffer;
  private readonly drawArguments: GPUBuffer;
  private runoff = 0;

  constructor(device: GPUDevice, profile: RainProfile, quality: WaterRainQuality) {
    this.profile = profile;
    this.capacity = quality.dripSites;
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

  /** 每帧开头设好檐口此刻的水量，0–1。 */
  update(runoff: number): void {
    this.runoff = runoff;
  }

  /** 挡雨深度图重画之后调用。 */
  collect(graph: RenderGraph, shelterSize: number): void {
    const { drawArguments } = this;
    graph.compute({
      name: 'rain.collectDrips',
      shader: { path: 'plugins/water-rain/shaders/rain/reset_drips.wgsl' },
      bindings: { drawArguments },
      dispatch: { groups: [1, 1, 1] },
    });
    const groups = Math.ceil(shelterSize / TEXELS_PER_GROUP);
    graph.compute({
      name: 'rain.collectDrips',
      shader: { path: 'plugins/water-rain/shaders/rain/collect_drips.wgsl' },
      bindings: {
        drawArguments,
        sites: this.sites,
        collect: {
          capacity: this.capacity,
          dropsPerSite: DROPS_PER_SITE,
          minimumDrop: this.profile.drips.minimumDrop,
        },
      },
      dispatch: { groups: [groups, groups, 1] },
    });
  }

  /** 给每一滴画一个方片；shader 决定画的是水线、水花还是水面受力。 */
  drawSprites(graph: RenderGraph, pass: DripPass): void {
    if (this.runoff < DRY) return;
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
          splashHeight: splashes.water,
        },
        ...pass.bindings,
      },
      color: [pass.color],
      depth: pass.depth,
      draw: ({ encoder, setPipeline }) => {
        setPipeline({ shader, blend: pass.blend, depth: { write: false }, topology: 'triangle-strip' });
        encoder.drawIndirect(this.drawArguments, 0);
      },
    });
  }

  /** 水线和落地的水花。 */
  draw(graph: RenderGraph, frame: FrameContext, blend: GPUBlendState): void {
    const target = { color: { target: frame.targets.hdr }, depth: { target: frame.targets.depth }, blend };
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
}
