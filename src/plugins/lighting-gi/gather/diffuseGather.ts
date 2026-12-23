import type { FrameContext, GraphTexture, RenderGraph, TextureDesc } from '#engine';
import { NEVER_REST, historyLimit, restSchedule, type RestSchedule } from '../historyLimit.ts';
import type { EconomySettings, GatherQuality } from '../quality.ts';
import { RayQueue } from '../rayQueue.ts';

const SHADERS = 'plugins/lighting-gi/shaders/gather';
/** 一次模糊的步长，单位是低分辨率的格子。 */
const FILTER_STRIDES = [1, 2, 4];
/** 刚切镜头时也至少按这么多帧平均：探针垫底算 3 帧，加上这一帧。 */
const SHORTEST_HISTORY = 4;

/** 逐像素的漫反射间接光：低分辨率找回历史、射光线、并进历史，再沿表面模糊、放大。截图档全分辨率，只积累。 */
export class DiffuseGather {
  private readonly quality: GatherQuality;
  private readonly queue: RayQueue;

  constructor(device: GPUDevice, quality: GatherQuality) {
    this.quality = quality;
    this.queue = new RayQueue(device, 'gi.gatherQueue');
  }

  addPasses(
    graph: RenderGraph,
    frame: FrameContext,
    framesSinceCut: number,
    economy: EconomySettings,
  ): GraphTexture {
    const { divisor } = this.quality;
    const size = [Math.ceil(graph.width / divisor), Math.ceil(graph.height / divisor)] as const;
    const desc: TextureDesc = { format: 'rgba16float', size };
    const color = graph.history('gi.gather', desc);
    const guide = graph.history('gi.gatherGuide', desc);
    const longestHistory = color.valid ? historyLimit(this.quality.longestHistory, frame, framesSinceCut) : 0;
    const rest = restSchedule(economy.rest, longestHistory, this.quality.longestHistory);

    const past = graph.texture('gi.gatherPast', desc);
    const pastGuide = graph.texture('gi.gatherPastGuide', desc);
    const queue = this.queue.emptied(size[0] * size[1]);
    graph.compute({
      name: 'gi.gatherReproject',
      shader: { path: `${SHADERS}/reproject.wgsl`, defines: { DIVISOR: divisor } },
      bindings: {
        params: { isHistoryValid: longestHistory > 0 ? 1 : 0, rest },
        history: color.previous,
        guideHistory: guide.previous,
        output: past,
        guideOutput: pastGuide,
        queue,
      },
      dispatch: { over: past },
    });
    const traced = this.trace(graph, desc, queue);
    // 需要模糊时，存进历史的是模糊过一次的结果，收敛更快
    const accumulated = divisor === 1 ? color.current : graph.texture('gi.gatherAccumulated', desc);
    graph.compute({
      name: 'gi.gatherAccumulate',
      shader: { path: `${SHADERS}/accumulate.wgsl` },
      bindings: {
        params: { longestHistory: Math.max(longestHistory, SHORTEST_HISTORY), rest },
        traced,
        past,
        pastGuide,
        output: accumulated,
        guideOutput: guide.current,
      },
      dispatch: { over: accumulated },
    });
    if (divisor === 1) return accumulated;
    return this.upsample(
      graph,
      this.filter(graph, accumulated, color.current, guide.current, rest),
      guide.current,
    );
  }

  private trace(graph: RenderGraph, desc: TextureDesc, queue: GPUBuffer): GraphTexture {
    const { divisor, rays, bounces, brightestSample } = this.quality;
    const output = graph.texture('gi.gatherTraced', desc);
    graph.compute({
      name: 'gi.gather',
      shader: { path: `${SHADERS}/trace.wgsl`, defines: { DIVISOR: divisor, RAYS: rays, BOUNCES: bounces } },
      bindings: { params: { brightestSample }, queue, output },
      dispatch: { indirect: queue },
    });
    return output;
  }

  private filter(
    graph: RenderGraph,
    source: GraphTexture,
    history: GraphTexture,
    guide: GraphTexture,
    rest: RestSchedule,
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
        bindings: { params: { rest: index === 0 ? rest : NEVER_REST }, source: input, guide, output },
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
