import type { FrameContext, GraphTexture, RenderGraph, TextureDesc } from '#engine';
import { historyLimit } from '../historyLimit.ts';
import type { ReflectionQuality } from '../quality.ts';

const SHADERS = 'plugins/lighting-gi/shaders/reflections';
/** RayQueue 开头的派发参数和计数，字节。 */
const QUEUE_HEADER = 16;
/** 抽样时波瓣外沿裁掉这么多，少很多噪点，略微偏锐。求平均时不用裁。 */
const LOBE_TRIM = 0.3;

/** 反射：屏幕空间追踪，没追到的接 BVH，太粗糙的用探针；再重用邻居、时域积累、轻微模糊。 */
export class Reflections {
  private readonly device: GPUDevice;
  private readonly quality: ReflectionQuality;
  private queue: GPUBuffer | undefined;

  constructor(device: GPUDevice, quality: ReflectionQuality) {
    this.device = device;
    this.quality = quality;
  }

  addPasses(graph: RenderGraph, frame: FrameContext, framesSinceCut: number): GraphTexture {
    const isAccumulating = frame.accumulation !== undefined;
    const rays = this.traceRays(graph, framesSinceCut > 0, isAccumulating);
    const resolved = graph.texture('gi.reflectResolved', { format: 'rgba16float', size: 'full' });
    graph.compute({
      name: 'gi.reflectResolve',
      shader: { path: `${SHADERS}/resolve.wgsl`, defines: { DIVISOR: this.quality.divisor } },
      bindings: {
        params: { maxRoughness: this.quality.maxRoughness },
        rayColor: rays.color,
        rayDirection: rays.direction,
        output: resolved,
      },
      dispatch: { over: resolved },
    });
    const accumulated = this.accumulate(graph, frame, framesSinceCut, resolved);
    return isAccumulating ? accumulated.color : filter(graph, accumulated.color, accumulated.guide);
  }

  private traceRays(
    graph: RenderGraph,
    usesPreviousFrame: boolean,
    isAccumulating: boolean,
  ): { color: GraphTexture; direction: GraphTexture } {
    const { divisor, maxRoughness, screenSteps, bounces } = this.quality;
    const size = [Math.ceil(graph.width / divisor), Math.ceil(graph.height / divisor)] as const;
    const desc: TextureDesc = { format: 'rgba16float', size };
    const color = graph.texture('gi.reflectColor', desc);
    const direction = graph.texture('gi.reflectDirection', desc);
    const queue = this.emptyQueue(size[0] * size[1]);
    const shared = { DIVISOR: divisor, USE_PREVIOUS_FRAME: usesPreviousFrame };
    graph.compute({
      name: 'gi.reflectScreen',
      shader: { path: `${SHADERS}/screen.wgsl`, defines: { ...shared, SCREEN_STEPS: screenSteps } },
      bindings: {
        params: { maxRoughness, lobeTrim: isAccumulating ? 0 : LOBE_TRIM },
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

  private accumulate(
    graph: RenderGraph,
    frame: FrameContext,
    framesSinceCut: number,
    current: GraphTexture,
  ): { color: GraphTexture; guide: GraphTexture } {
    const color = graph.history('gi.reflect', { format: 'rgba16float', size: 'full' });
    const guide = graph.history('gi.reflectGuide', { format: 'rgba16float', size: 'full' });
    const longestHistory = color.valid ? historyLimit(this.quality.longestHistory, frame, framesSinceCut) : 0;
    graph.compute({
      name: 'gi.reflectTemporal',
      shader: { path: `${SHADERS}/temporal.wgsl` },
      bindings: {
        params: { longestHistory, isAccumulating: frame.accumulation === undefined ? 0 : 1 },
        current,
        history: color.previous,
        guideHistory: guide.previous,
        output: color.current,
        guideOutput: guide.current,
      },
      dispatch: { over: color.current },
    });
    return { color: color.current, guide: guide.current };
  }

  /** 间接派发的参数每帧从 0 组开始，由着色器往上加。 */
  private emptyQueue(rays: number): GPUBuffer {
    const size = QUEUE_HEADER + rays * 4;
    if (this.queue?.size !== size) {
      this.queue?.destroy();
      const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST;
      this.queue = this.device.createBuffer({ label: 'gi.reflectQueue', size, usage });
    }
    this.device.queue.writeBuffer(this.queue, 0, new Uint32Array([0, 1, 1, 0]));
    return this.queue;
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
