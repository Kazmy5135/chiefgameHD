import type { Mat4 } from 'wgpu-matrix';
import type { World } from '../ecs/world.ts';
import type { Gpu } from '../gpu/device.ts';
import { GpuTimer } from '../gpu/gpuTimer.ts';
import type { PipelineCache } from '../gpu/pipelineCache.ts';
import type { ShaderLibrary } from '../gpu/shaderLibrary.ts';
import { UniformArena } from '../gpu/uniformArena.ts';
import {
  HistoryStore,
  RenderGraph,
  ResourcePool,
  usageFor,
  type GraphServices,
  PassGroups,
  type GraphTexture,
  type HistoryTextures,
} from '../graph/index.ts';
import type { Levels } from '../scene/levels.ts';
import type { Weather } from '../weather/weather.ts';
import { RENDER_STAGES, type FrameContext, type RenderFeature } from './feature.ts';
import { FrameUniforms, type FrameState } from './frameUniforms.ts';
import { selectLods } from './lod.ts';
import { NO_THRIFT, type Thrift } from './frameBudget.ts';
import { lookConfig, type Look } from './look.ts';
import { addDebugView, type DebugViewOptions } from './passes/debugView.ts';
import { addDepthPyramid } from './passes/depthPyramid.ts';
import { addFinish } from './passes/finish.ts';
import { addGBuffer, createDepth, createMotion } from './passes/gbuffer.ts';
import { addDefaultIndirect, addLighting, addTransparent } from './passes/lighting.ts';
import { LocalLights } from './passes/localLights.ts';
import { NeutralInputs } from './passes/neutralInputs.ts';
import { addSkinning } from './passes/skinning.ts';
import { SunShadows } from './passes/sunShadows.ts';
import { addTemporal, createTemporalHistory } from './passes/temporal.ts';
import type { Material } from './materials/materialLibrary.ts';
import { ENGINE_QUALITY, type EngineQuality, type QualityTier } from './quality.ts';
import { SceneRenderer } from './sceneRenderer.ts';
import { CloudSky } from './sky/cloudSky.ts';
import type { CameraState } from './view.ts';

/** 渲染一帧需要的输入。 */
export interface FrameInput {
  readonly world: World;
  readonly weather: Weather;
  readonly levels: Levels;
  readonly camera: CameraState;
  readonly exposureOffset: number;
  readonly time: number;
  readonly dt: number;
  readonly accumulation: number | undefined;
}

/** 登记完 pass、还没交给显卡的一帧。 */
interface RecordedFrame {
  readonly graph: RenderGraph;
  readonly frame: FrameContext;
  readonly output: GraphTexture;
}

/** 抖动序列至少这么长；截图累积时每帧都用不同的位置。 */
const MIN_JITTER_LENGTH = 16;

/** 按阶段组织一帧：引擎自己的 pass 在前，各插件的随后。 */
export class Renderer {
  readonly timer: GpuTimer;
  look: Look = lookConfig.parse({});
  /** 帧率不够时省到什么程度，下一帧生效。 */
  thrift: Thrift = NO_THRIFT;
  /** 调试面板正在看的中间纹理。 */
  debugView: DebugViewOptions | undefined;
  /** 上一帧的纹理名单，供调试面板列出。 */
  textureNames: readonly string[] = [];
  private readonly gpu: Gpu;
  private readonly context: GPUCanvasContext;
  private readonly tier: QualityTier;
  private readonly quality: EngineQuality;
  private readonly services: GraphServices;
  private readonly uniforms: UniformArena;
  private readonly frames: FrameUniforms;
  private readonly scene: SceneRenderer;
  private readonly neutral: NeutralInputs;
  private readonly sky: CloudSky;
  private readonly features: RenderFeature[] = [];
  private readonly sunShadows: SunShadows;
  private readonly localLights: LocalLights;
  private frameIndex = 0;
  private hasRehearsed = false;
  private previousViewProjection: Mat4 | undefined;
  private previousExposure: number | undefined;

  constructor(
    gpu: Gpu,
    shaders: ShaderLibrary,
    pipelines: PipelineCache,
    context: GPUCanvasContext,
    tier: QualityTier,
  ) {
    const { device } = gpu;
    this.gpu = gpu;
    this.context = context;
    this.tier = tier;
    this.quality = ENGINE_QUALITY[tier];
    this.timer = new GpuTimer(device);
    this.uniforms = new UniformArena(device);
    this.services = {
      device,
      shaders,
      pipelines,
      timer: this.timer,
      pool: new ResourcePool(device),
      history: new HistoryStore(device, ({ format, dimension }) => usageFor(format, dimension)),
      groups: new PassGroups(device, this.uniforms),
    };
    this.frames = new FrameUniforms(device, shaders, pipelines, this.uniforms);
    this.scene = new SceneRenderer(device, pipelines, this.quality.shadowSamples);
    this.neutral = new NeutralInputs(device);
    this.sky = new CloudSky(device, this.quality.skyMapSize);
    this.sunShadows = new SunShadows(device, this.quality.sunShadowSize);
    this.localLights = new LocalLights(device, shaders, this.quality);
  }

  addFeature(feature: RenderFeature): void {
    this.features.push(feature);
  }

  /** 切镜头、跳时刻后调用，时域效果从头开始；帧号归零，截图才能重现。 */
  resetHistory(): void {
    this.services.history.invalidate();
    this.sunShadows.reset();
    this.previousViewProjection = undefined;
    this.previousExposure = undefined;
    this.frameIndex = 0;
  }

  /** 等各功能准备好画眼下的模型。 */
  async prepare(): Promise<void> {
    await Promise.all(this.features.map((feature) => feature.prepare?.()));
  }

  /** 换场景：各模块的跨帧状态也回到初始。 */
  resetScene(): void {
    this.scene.reset();
    this.localLights.reset();
    for (const feature of this.features) feature.reset?.();
    this.resetHistory();
  }

  /** 缺的管线当场编，会卡住页面。 */
  render(input: FrameInput): void {
    this.submit(this.record(input));
  }

  /** 缺的管线先在后台编好再画。等的时候页面照常响应，但不能插进别的帧。 */
  async renderWhenReady(input: FrameInput): Promise<void> {
    const recorded = this.record(input);
    await Promise.all([recorded.graph.prepare(), this.rehearse(recorded)]);
    // 等过之后，之前拿到的画布贴图已经过期
    recorded.output.gpu = this.context.getCurrentTexture();
    this.submit(recorded);
  }

  /** 新材质的管线都在后台编好再返回，第一次出现就能直接画。 */
  prepareMaterial(material: Material): Promise<unknown> {
    return this.scene.prepareMaterial(material);
  }

  /** 挡在人前面的东西要透掉时用的管线，在后台慢慢编好。 */
  prepareSeeThrough(): Promise<void> {
    return this.scene.prepareSeeThrough();
  }

  /** 各功能平时不登记的 pass，头一回也把管线编好。 */
  private async rehearse({ graph, frame }: RecordedFrame): Promise<void> {
    if (this.hasRehearsed) return;
    this.hasRehearsed = true;
    const building = this.features.map(({ rehearse }) => {
      const extra = graph.fork();
      rehearse?.(extra, frame);
      return extra.prepareAll();
    });
    await Promise.all([...building, rehearseResample(graph.fork())]);
  }

  private record(input: FrameInput): RecordedFrame {
    const { device } = this.gpu;
    const canvas = this.context.getCurrentTexture();
    const scale = this.quality.renderScale * this.thrift.renderScale;
    const width = Math.max(1, Math.round(canvas.width * scale));
    const height = Math.max(1, Math.round(canvas.height * scale));
    const state = this.frameState(input, width, height);
    const view = this.frames.createView(input.camera, state, {
      jitter: jitterAt(this.frameIndex, Math.max(MIN_JITTER_LENGTH, this.quality.accumulatedFrames)),
      previousViewProjection: this.previousViewProjection,
    });
    const graph = new RenderGraph(this.services, view.frameGroup, width, height);
    const output = graph.external('output', canvas);
    const history = createTemporalHistory(graph, canvas);
    const frame: FrameContext = {
      device,
      view,
      world: input.world,
      weather: input.weather,
      levels: input.levels,
      tier: this.tier,
      economy: this.thrift.economy,
      time: input.time,
      dt: input.dt,
      exposure: state.exposure,
      frameIndex: this.frameIndex,
      accumulation: input.accumulation,
      // lighting 之前 hdr 是上一帧的内容
      targets: { depth: createDepth(graph), motion: createMotion(graph), hdr: history.previous },
      scene: this.scene,
      createView: (camera, size) => this.frames.createView(camera, { ...state, ...size }),
      clusterLights: (target, other) => this.localLights.cluster(target, other),
    };

    selectLods(input.world, {
      camera: input.camera,
      height,
      maxPixelError: this.quality.lodPixelError,
      isCut: this.previousViewProjection === undefined,
    });
    this.scene.prepare(input.world);
    this.neutral.share(graph, input.weather.state);
    graph.shared.previousHdr = history.previous;
    this.recordStages(graph, frame, this.engineStages(output, history));
    if (this.debugView) addDebugView(graph, output, this.debugView);

    this.textureNames = graph.textureNames;
    this.previousViewProjection = view.viewProjection;
    this.frameIndex++;
    return { graph, frame, output };
  }

  private recordStages(graph: RenderGraph, frame: FrameContext, engine: RenderFeature['stages']): void {
    for (const stage of RENDER_STAGES) {
      engine[stage]?.(graph, frame);
      for (const feature of this.features) feature.stages[stage]?.(graph, frame);
    }
  }

  private engineStages(output: GraphTexture, history: HistoryTextures): RenderFeature['stages'] {
    const { quality } = this;
    return {
      simulate: (graph, frame) => {
        this.sky.addPasses(graph, frame);
        addSkinning(graph, frame, this.scene.primitives);
      },
      shadows: (graph, frame) => {
        this.sunShadows.addPasses(graph, frame);
        this.localLights.addPasses(graph, frame);
      },
      geometry: addGBuffer,
      surface: addDepthPyramid,
      indirect: addDefaultIndirect,
      lighting: (graph, frame) => addLighting(graph, frame, quality.shadowSamples),
      transparent: addTransparent,
      post: (graph, frame) => {
        addTemporal(graph, frame, history);
        addFinish(graph, frame, this.look, output);
      },
    };
  }

  private submit({ graph }: RecordedFrame): void {
    const { device } = this.gpu;
    const { groups, pool, history } = this.services;
    const encoder = device.createCommandEncoder({ label: 'frame' });
    graph.execute(encoder);
    const collectTimings = this.timer.resolve(encoder);
    this.scene.flush();
    this.uniforms.flush();
    device.queue.submit([encoder.finish()]);
    collectTimings();
    groups.endFrame();
    pool.endFrame();
    history.endFrame();
  }

  private frameState(
    { weather, levels, exposureOffset, time, dt }: FrameInput,
    width: number,
    height: number,
  ): FrameState {
    // EV100 的定义：亮度 1.2 × 2^EV 对应中间调上限
    const offset = Number.isFinite(exposureOffset) ? exposureOffset : 0;
    const stops = Math.min(DARKEST_STOPS, Math.max(BRIGHTEST_STOPS, weather.state.exposure - offset));
    const exposure = 1 / (1.2 * 2 ** stops);
    const exposureChange = this.previousExposure === undefined ? 1 : exposure / this.previousExposure;
    this.previousExposure = exposure;
    const { frameIndex } = this;
    return { width, height, time, dt, exposure, exposureChange, frameIndex, weather: weather.state, levels };
  }
}

/** 不管内容和镜头给什么，EV100 都在这个范围里；越小画面越亮。 */
const BRIGHTEST_STOPS = -6;
const DARKEST_STOPS = 16;

/** 自动降分辨率时才用到，提前编好，切换那一帧才不顿。 */
function rehearseResample(graph: RenderGraph): Promise<void> {
  const desc = { format: 'rgba16float', size: 'full' } as const;
  graph.resample(graph.texture('source', desc), graph.texture('target', desc));
  return graph.prepareAll();
}

/** Halton(2, 3) 序列，范围 ±0.5 像素。 */
function jitterAt(frameIndex: number, length: number): [number, number] {
  const index = (frameIndex % length) + 1;
  return [halton(index, 2) - 0.5, halton(index, 3) - 0.5];
}

function halton(index: number, base: number): number {
  let [result, fraction] = [0, 1];
  for (let i = index; i > 0; i = Math.floor(i / base)) {
    fraction /= base;
    result += fraction * (i % base);
  }
  return result;
}
