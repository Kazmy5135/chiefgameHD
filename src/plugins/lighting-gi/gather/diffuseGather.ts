import type { FrameContext, GraphTexture, RenderGraph, TextureDesc } from '#engine';
import type { GatherQuality } from '../quality.ts';

const SHADERS = 'plugins/lighting-gi/shaders/gather';
/** 一次模糊的步长，单位是低分辨率的格子。 */
const FILTER_STRIDES = [1, 2, 4];

/** 逐像素的漫反射间接光：低分辨率射光线、时域积累、沿表面模糊、放大。截图档全分辨率，只积累。 */
export class DiffuseGather {
  private readonly quality: GatherQuality;

  constructor(quality: GatherQuality) {
    this.quality = quality;
  }

  addPasses(graph: RenderGraph, frame: FrameContext, isCut: boolean): GraphTexture {
    const { divisor, rays, bounces, brightestSample } = this.quality;
    const size = [Math.ceil(graph.width / divisor), Math.ceil(graph.height / divisor)] as const;
    const desc: TextureDesc = { format: 'rgba16float', size };
    const traced = graph.texture('gi.gatherTraced', desc);
    const tracedGuide = graph.texture('gi.gatherTracedGuide', desc);
    graph.compute({
      name: 'gi.gather',
      shader: { path: `${SHADERS}/trace.wgsl`, defines: { DIVISOR: divisor, RAYS: rays, BOUNCES: bounces } },
      bindings: { params: { brightestSample }, output: traced, guideOutput: tracedGuide },
      dispatch: { over: traced },
    });

    const color = graph.history('gi.gather', desc);
    const guide = graph.history('gi.gatherGuide', desc);
    const longestHistory = color.valid && !isCut ? this.historyLimit(frame) : 0;
    // 需要模糊时，存进历史的是模糊过一次的结果，收敛更快
    const accumulated = divisor === 1 ? color.current : graph.texture('gi.gatherAccumulated', desc);
    graph.compute({
      name: 'gi.gatherTemporal',
      shader: { path: `${SHADERS}/temporal.wgsl`, defines: { DIVISOR: divisor } },
      bindings: {
        params: { longestHistory },
        current: traced,
        guide: tracedGuide,
        history: color.previous,
        guideHistory: guide.previous,
        output: accumulated,
        guideOutput: guide.current,
      },
      dispatch: { over: accumulated },
    });
    if (divisor === 1) return accumulated;
    return this.upsample(graph, this.filter(graph, accumulated, color.current, guide.current), guide.current);
  }

  private historyLimit(frame: FrameContext): number {
    return frame.accumulation === undefined ? this.quality.longestHistory : Number.MAX_SAFE_INTEGER;
  }

  private filter(
    graph: RenderGraph,
    source: GraphTexture,
    history: GraphTexture,
    guide: GraphTexture,
  ): GraphTexture {
    return FILTER_STRIDES.reduce((input, stride, index) => {
      const { width, height } = input;
      const output =
        index === 0
          ? history
          : graph.texture(`gi.gatherFiltered${index}`, { format: 'rgba16float', size: [width, height] });
      graph.compute({
        name: 'gi.gatherFilter',
        shader: {
          path: `${SHADERS}/filter.wgsl`,
          defines: { STRIDE: stride, DIVISOR: this.quality.divisor },
        },
        bindings: { source: input, guide, output },
        dispatch: { over: output },
      });
      return output;
    }, source);
  }

  private upsample(graph: RenderGraph, source: GraphTexture, guide: GraphTexture): GraphTexture {
    const output = graph.texture('gi.diffuse', { format: 'rgba16float', size: 'full' });
    graph.compute({
      name: 'gi.gatherUpsample',
      shader: { path: `${SHADERS}/upsample.wgsl` },
      bindings: { source, guide, output },
      dispatch: { over: output },
    });
    return output;
  }
}
