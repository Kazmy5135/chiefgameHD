import type { FrameContext, GraphTexture, RenderGraph, TextureDesc } from '#engine';
import { historyLimit, restSchedule, type RestSchedule } from '../historyLimit.ts';
import type { EconomySettings, ReflectionQuality } from '../quality.ts';
import { RayQueue } from '../rayQueue.ts';

const SHADERS = 'plugins/lighting-gi/shaders/reflections';
/** 抽样时波瓣外沿裁掉这么多，少很多噪点，略微偏锐。求平均时不用裁。 */
const LOBE_TRIM = 0.3;

/** 这一帧怎么省。 */
interface Savings {
  readonly guideHistory: GraphTexture;
  readonly rest: RestSchedule;
  readonly economy: EconomySettings;
}

/** 反射：屏幕空间追踪，没追到的接 BVH，太粗糙的用探针；再重用邻居、时域积累、轻微模糊。 */
export class Reflections {
  private readonly quality: ReflectionQuality;
  private readonly queue: RayQueue;

  constructor(device: GPUDevice, quality: ReflectionQuality) {
    this.quality = quality;
    this.queue = new RayQueue(device, 'gi.reflectQueue');
  }

  addPasses(
    graph: RenderGraph,
    frame: FrameContext,
    framesSinceCut: number,
    economy: EconomySettings,
  ): GraphTexture {
    const isAccumulating = frame.accumulation !== undefined;
    const color = graph.history('gi.reflect', { format: 'rgba16float', size: 'full' });
    const guide = graph.history('gi.reflectGuide', { format: 'rgba16float', size: 'full' });
    const { longestHistory } = this.quality;
    const historyFrames = color.valid ? historyLimit(longestHistory, frame, framesSinceCut) : 0;
    const rays = this.traceRays(graph, framesSinceCut > 0, isAccumulating, {
      guideHistory: guide.previous,
      rest: restSchedule(economy.rest, historyFrames, longestHistory),
      economy,
    });
    const resolved = graph.texture('gi.reflectResolved', { format: 'rgba16float', size: 'full' });
    graph.compute({
      name: 'gi.reflectResolve',
      shader: { path: `${SHADERS}/resolve.wgsl`, defines: { DIVISOR: this.quality.divisor } },
      bindings: {
        rayColor: rays.color,
        rayDirection: rays.direction,
        output: resolved,
      },
      dispatch: { over: resolved },
    });
    graph.compute({
      name: 'gi.reflectTemporal',
      shader: { path: `${SHADERS}/temporal.wgsl` },
      bindings: {
        params: { longestHistory: historyFrames, isAccumulating: isAccumulating ? 1 : 0 },
        current: resolved,
        history: color.previous,
        guideHistory: guide.previous,
        output: color.current,
        guideOutput: guide.current,
      },
      dispatch: { over: color.current },
    });
    return isAccumulating ? color.current : filter(graph, color.current, guide.current);
  }

  private traceRays(
    graph: RenderGraph,
    usesPreviousFrame: boolean,
    isAccumulating: boolean,
    { guideHistory, rest, economy }: Savings,
  ): { color: GraphTexture; direction: GraphTexture } {
    const { divisor, maxRoughness, screenSteps, bounces } = this.quality;
    const size = [Math.ceil(graph.width / divisor), Math.ceil(graph.height / divisor)] as const;
    const desc: TextureDesc = { format: 'rgba16float', size };
    const color = graph.texture('gi.reflectColor', desc);
    const direction = graph.texture('gi.reflectDirection', desc);
    const queue = this.queue.emptied(size[0] * size[1]);
    const shared = { DIVISOR: divisor, USE_PREVIOUS_FRAME: usesPreviousFrame };
    graph.compute({
      name: 'gi.reflectScreen',
      shader: { path: `${SHADERS}/screen.wgsl`, defines: { ...shared, SCREEN_STEPS: screenSteps } },
      bindings: {
        params: {
          maxRoughness: Math.min(maxRoughness, economy.maxRoughness),
          lobeTrim: isAccumulating ? 0 : LOBE_TRIM,
          rest,
          smoothestResting: economy.smoothestResting,
        },
        guideHistory,
        queue,
        rayColor: color,
        rayDirection: direction,
      },
      dispatch: { over: color },
    });
    graph.compute({
      name: 'gi.reflectWorld',
      shader: { path: `${SHADERS}/world.wgsl`, defines: { ...shared, BOUNCES: bounces } },
      bindings: { queue, rayDirection: direction, rayColor: color },
      dispatch: { indirect: queue },
    });
    return { color, direction };
  }
}

function filter(graph: RenderGraph, source: GraphTexture, guide: GraphTexture): GraphTexture {
  const output = graph.texture('gi.specular', { format: 'rgba16float', size: 'full' });
  graph.compute({
    name: 'gi.reflectFilter',
    shader: { path: `${SHADERS}/filter.wgsl` },
    bindings: { source, guide, output },
    dispatch: { over: output },
  });
  return output;
}
