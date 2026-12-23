import type { Bindings, ColorTarget, DepthTarget, FrameContext, GraphTexture, RenderGraph } from '#engine';
import type { RainProfile } from '../config/rainProfile.ts';
import { DROPLET_DEFINES } from '../quality.ts';

/** 同一处同时在空中的最多几滴，与 lib/drips.wgsl 相同。 */
export const DROPS_PER_SITE = 4;
/** lib/drips_format.wgsl 的 DripSite 有多大。 */
export const SITE_BYTES = 32;

/** 会滴水的一批地方：檐口、渗水的石缝。水面和雨都只认这个接口。 */
export interface DripEmitter {
  /** 给每一滴（或每一处）画一个方片；shader 决定画的是水珠、水帘、水花还是水面受力。 */
  drawSprites(graph: RenderGraph, pass: DripPass): void;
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

export interface DripSource {
  readonly sites: GPUBuffer;
  /** 此刻的水量，0–1。 */
  readonly runoff: number;
  /** 和檐口不一样的长相，见 lib/drips.wgsl 的 DripLook。 */
  readonly look?: Readonly<Record<string, number>>;
  draw(encoder: GPURenderPassEncoder, perSite: boolean): void;
}

export function drawDripSprites(
  graph: RenderGraph,
  { drips, splashes, streaks }: RainProfile,
  source: DripSource,
  pass: DripPass,
): void {
  const shader = { path: `plugins/water-rain/shaders/${pass.shader}`, defines: DROPLET_DEFINES };
  graph.raster({
    name: pass.name,
    shader,
    bindings: {
      dripSites: source.sites,
      dripLook: {
        runoff: source.runoff,
        rate: drips.rate,
        width: drips.width,
        shutter: streaks.shutter,
        color: streaks.color,
        brightness: drips.brightness,
        splashSize: splashes.water,
        fallSpacing: drips.falls.spacing,
        fallWidth: drips.falls.width,
        streamWidth: drips.streamWidth,
        ...source.look,
      },
      ...pass.bindings,
    },
    color: [pass.color],
    depth: pass.depth,
    draw: ({ encoder, setPipeline }) => {
      setPipeline({ shader, blend: pass.blend, depth: { write: false }, topology: 'triangle-strip' });
      source.draw(encoder, pass.perSite ?? false);
    },
  });
}

/** 水帘、水珠和落地的水花。background 是还没画它们的画面，水帘透过去看到的就是它。 */
export function drawDrips(
  emitter: DripEmitter,
  graph: RenderGraph,
  frame: FrameContext,
  blend: GPUBlendState,
  background: GraphTexture,
): void {
  const target = { color: { target: frame.targets.hdr }, depth: { target: frame.targets.depth }, blend };
  emitter.drawSprites(graph, {
    name: 'rain.streams',
    shader: 'rain/streams.wgsl',
    perSite: true,
    bindings: { background },
    ...target,
  });
  emitter.drawSprites(graph, { name: 'rain.drips', shader: 'rain/drips.wgsl', ...target });
  emitter.drawSprites(graph, { name: 'rain.dripSplashes', shader: 'rain/drip_splashes.wgsl', ...target });
}
