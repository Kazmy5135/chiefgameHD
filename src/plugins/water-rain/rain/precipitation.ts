import type { FrameContext, RenderGraph } from '#engine';
import { PREMULTIPLIED } from '../blend.ts';
import type { RainProfile } from '../config/rainProfile.ts';
import { DROPLET_DEFINES, type WaterRainQuality } from '../quality.ts';

const STREAKS = { path: 'plugins/water-rain/shaders/rain/streaks.wgsl', defines: DROPLET_DEFINES };
const SHEETS = { path: 'plugins/water-rain/shaders/rain/sheets.wgsl', defines: DROPLET_DEFINES };
const SPLASHES = { path: 'plugins/water-rain/shaders/rain/splashes.wgsl', defines: DROPLET_DEFINES };
/** 与 rain/sheets.wgsl 的 SEGMENTS × ROWS × 6 相同。 */
const SHEET_VERTICES = 96 * 16 * 6;

/** 半空里的雨和打出来的水花。 */
export class Precipitation {
  private readonly profile: RainProfile;
  private readonly quality: WaterRainQuality;

  constructor(profile: RainProfile, quality: WaterRainQuality) {
    this.profile = profile;
    this.quality = quality;
  }

  register(graph: RenderGraph, frame: FrameContext): void {
    if (frame.weather.state.rain > 0) this.draw(graph, frame);
  }

  /** 不管下没下雨都登记；提前编管线时直接调它。 */
  draw(graph: RenderGraph, frame: FrameContext): void {
    this.drawRain(graph, frame);
    this.drawSplashes(graph, frame);
  }

  private drawRain(graph: RenderGraph, frame: FrameContext): void {
    const { fallSpeed, streaks } = this.profile;
    const state = { blend: PREMULTIPLIED, depth: { write: false } } as const;
    graph.raster({
      name: 'rain.streaks',
      shader: STREAKS,
      bindings: { rainLook: { ...streaks, fallSpeed } },
      color: [{ target: frame.targets.hdr }],
      depth: { target: frame.targets.depth },
      draw: ({ encoder, setPipeline }) => {
        // 由远到近。
        setPipeline({ shader: SHEETS, ...state });
        for (let layer = streaks.sheets.length - 1; layer >= 0; layer--)
          encoder.draw(SHEET_VERTICES, 1, 0, layer);
        setPipeline({ shader: STREAKS, ...state, topology: 'triangle-strip' });
        encoder.draw(4, this.quality.streaks);
      },
    });
  }

  private drawSplashes(graph: RenderGraph, frame: FrameContext): void {
    const { radius, metal, wood, water, brightness } = this.profile.splashes;
    graph.raster({
      name: 'rain.splashes',
      shader: SPLASHES,
      bindings: { splashes: { radius, sizes: [metal, wood, water], brightness } },
      color: [{ target: frame.targets.hdr }],
      depth: { target: frame.targets.depth },
      draw: ({ encoder, setPipeline }) => {
        setPipeline({
          shader: SPLASHES,
          blend: PREMULTIPLIED,
          depth: { write: false },
          topology: 'triangle-strip',
        });
        encoder.draw(4, this.quality.splashes);
      },
    });
  }
}
