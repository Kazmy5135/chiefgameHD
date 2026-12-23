import { registerBasicShapes } from './assets/basicShapes.ts';
import { ModelGenerators } from './assets/modelGenerators.ts';
import { ModelSpawner } from './assets/modelSpawner.ts';
import { animationSystem, skeletonSystem } from './animation/animationSystem.ts';
import type { ContentLibrary } from './content/contentLibrary.ts';
import { Clock, FIXED_STEP } from './core/clock.ts';
import { Random } from './core/random.ts';
import { SystemScheduler, type SystemContext, type SystemPhase } from './ecs/systems.ts';
import { World } from './ecs/world.ts';
import type { Gpu } from './gpu/device.ts';
import { PipelineCache } from './gpu/pipelineCache.ts';
import { ShaderLibrary } from './gpu/shaderLibrary.ts';
import { SHADER_HOOKS, type Plugin, type PluginContext } from './plugin.ts';
import { lookConfig } from './render/look.ts';
import { MaterialLibrary } from './render/materials/materialLibrary.ts';
import { MaterialModels, STANDARD_MODEL } from './render/materials/materialModels.ts';
import { TextureCache } from './render/materials/textureCache.ts';
import { MeshUploader } from './render/meshBuffers.ts';
import { ENGINE_QUALITY, type QualityTier } from './render/quality.ts';
import { Renderer, type FrameInput } from './render/renderer.ts';
import { type CameraState, type Focus, lookAt, perspective } from './render/view.ts';
import { SCENE_COMPONENTS } from './scene/components.ts';
import { EntityFactory } from './scene/entityFactory.ts';
import { levelsAt, type Levels, type LevelsConfig } from './scene/levels.ts';
import { camerasConfig, sceneConfig, type CameraShot } from './scene/sceneConfig.ts';
import { snapshotSystem, transformSystem } from './scene/transformSystem.ts';
import { Weather, weatherCycleSchema } from './weather/weather.ts';

const NEAR_PLANE = 0.05;
/** 截图前先模拟 8 秒，够怪物走完一次状态切换。 */
const SETTLE_STEPS = 8 / FIXED_STEP;

export interface EngineOptions {
  readonly gpu: Gpu;
  readonly canvas: HTMLCanvasElement;
  readonly content: ContentLibrary;
  /** WGSL 路径（从 src/ 算起）→ 源码。 */
  readonly shaderSources: ReadonlyMap<string, string>;
  /** public/assets/ 的网址，以斜杠结尾。 */
  readonly assetUrl: string;
  readonly tier: QualityTier;
  readonly seed: number;
}

/** 相机参数；机位和自由相机都给出它。 */
export interface CameraPose {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly fovY: number;
  readonly exposureOffset: number;
  /** 跟着谁：挡在他和镜头中间的东西透掉。 */
  readonly focus?: Focus;
}

/** 把各部分装起来，负责时间推进。 */
export class Engine {
  readonly gpu: Gpu;
  readonly shaders: ShaderLibrary;
  readonly renderer: Renderer;
  readonly world = new World();
  readonly clock = new Clock();
  readonly textures: TextureCache;
  /** 场景配置里的机位。 */
  shots: Readonly<Record<string, CameraShot>> = {};
  defaultShot = '';
  camera: CameraPose = { position: [0, 2, 8], target: [0, 1, 0], fovY: 45, exposureOffset: 0 };
  private readonly options: EngineOptions;
  private readonly systems = new SystemScheduler();
  private readonly random: Random;
  private readonly factory: EntityFactory;
  private readonly models: ModelSpawner;
  private readonly materials: MaterialLibrary;
  private readonly materialModels = new MaterialModels();
  private readonly generators = new ModelGenerators();
  private currentWeather: Weather | undefined;
  private sceneLevels: LevelsConfig = { lowestGround: 0 };

  constructor(options: EngineOptions) {
    const { gpu, content, canvas, tier, assetUrl } = options;
    const { device } = gpu;
    this.options = options;
    this.gpu = gpu;
    this.random = new Random(options.seed);
    this.shaders = new ShaderLibrary(device, options.shaderSources);
    Object.assign(this.shaders.globals, SHADER_HOOKS);
    const pipelines = new PipelineCache(device, this.shaders);

    const context = canvas.getContext('webgpu');
    if (!context) throw new Error('画布不支持 WebGPU');
    context.configure({ device, format: gpu.canvasFormat, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    this.renderer = new Renderer(gpu, this.shaders, pipelines, context, tier);

    this.textures = new TextureCache(device, pipelines, assetUrl, ENGINE_QUALITY[tier]);
    this.materials = new MaterialLibrary({
      device,
      content,
      pipelines,
      models: this.materialModels,
      shaders: this.shaders,
      textures: this.textures,
    });
    this.models = new ModelSpawner({
      generators: this.generators,
      materials: this.materials,
      meshes: new MeshUploader(device),
      random: this.random.fork(),
      baseUrl: assetUrl,
      prepareMaterial: (material) => this.renderer.prepareMaterial(material),
    });
    this.factory = new EntityFactory(this.world, content);
    this.registerBuiltins();
  }

  get weather(): Weather {
    if (!this.currentWeather) throw new Error('还没有加载场景');
    return this.currentWeather;
  }

  /** 水面和地面这一刻的高低。 */
  get levels(): Levels {
    return levelsAt(this.sceneLevels, this.weather.state);
  }

  async install(plugins: readonly Plugin[]): Promise<void> {
    const engine = this.options;
    for (const plugin of plugins) {
      const context: PluginContext = {
        device: this.gpu.device,
        tier: engine.tier,
        content: engine.content,
        world: this.world,
        systems: this.systems,
        random: this.random.fork(),
        textures: this.textures,
        materialModels: this.materialModels,
        modelGenerators: this.generators,
        registerComponent: (component) => this.factory.registerComponent(component),
        addFeature: (feature) => this.renderer.addFeature(feature),
        spawn: (config, parent) => this.factory.spawn({ components: {}, children: [], ...config }, parent),
        despawn: (entity) => this.factory.despawn(entity),
        setShaderHook: (hook, path) => {
          this.shaders.globals[hook] = path;
        },
      };
      await plugin.setup(context);
    }
  }

  /** 从头加载场景并等全部模型就绪。时间、随机数、跨帧状态都归零，同一个种子每次加载结果一样。 */
  async loadScene(path: string): Promise<void> {
    const { content } = this.options;
    const scene = content.load(path, sceneConfig);
    const cameras = content.load(scene.cameras, camerasConfig);
    // 旧场景没加载完的模型会按实体编号回填，等它们结束再重新编号；没加载成的不管
    await this.models.settle();
    this.world.clear();
    this.clock.reset();
    this.renderer.resetScene();
    this.random.reset();
    this.currentWeather = new Weather(content.load(scene.weather, weatherCycleSchema));
    this.sceneLevels = scene.levels;
    this.renderer.look = content.load(scene.look, lookConfig);
    this.shots = cameras.shots;
    this.defaultShot = cameras.default;
    for (const entity of scene.entities) this.factory.spawn(entity);
    await this.models.loadAll(this.world);
    // 第一个固定步就可能查地面和遮雨，位置要先算好
    transformSystem.update(this.systemContext(0));
    await this.renderer.prepare();
    this.selectShot(cameras.default);
  }

  /** 从头加载场景，摆好机位，跳到天气的某一秒并渲染稳定；省略 weatherTime 用机位自己的。结果只取决于参数。 */
  async stage(scene: string, shot: string, weatherTime?: number): Promise<void> {
    await this.loadScene(scene);
    const { weatherTime: preset } = this.selectShot(shot);
    await this.settleAt(weatherTime ?? preset);
  }

  selectShot(name: string): CameraShot {
    const shot = this.shots[name];
    if (!shot) throw new Error(`没有机位 ${name}，已有：${Object.keys(this.shots).join('、')}`);
    this.camera = shot;
    this.renderer.resetHistory();
    return shot;
  }

  /** 推进 elapsed 秒并渲染一帧。 */
  frame(elapsed: number): void {
    this.advance(elapsed);
    this.renderer.render(this.frameInput(elapsed));
  }

  /** 同 frame，但缺的管线先在后台编好再画，页面不卡。完成之前不要推进下一帧。 */
  async frameWhenReady(elapsed: number): Promise<void> {
    this.advance(elapsed);
    await this.renderer.renderWhenReady(this.frameInput(elapsed));
  }

  /**
   * 跳到一轮天气的某一秒并渲染出稳定的一帧。
   * 先不渲染地模拟几秒，让怪物进入这一刻该有的状态；再渲染几帧让时域效果稳定；最后按档位累积。
   */
  async settleAt(weatherTime: number): Promise<void> {
    const { warmupFrames, accumulatedFrames } = ENGINE_QUALITY[this.options.tier];
    const steps = SETTLE_STEPS + warmupFrames;
    this.weather.offset += weatherTime - this.weather.phase(this.clock.time + steps * FIXED_STEP);
    for (let i = 0; i < SETTLE_STEPS; i++) this.advance(FIXED_STEP);
    // 模拟中新造的实体，模型要等到位
    await this.models.loadAll(this.world);
    await this.renderer.prepare();
    this.renderer.resetHistory();
    for (let i = 0; i < warmupFrames; i++) await this.frameWhenReady(FIXED_STEP);
    if (accumulatedFrames === 1) return;
    for (let i = 0; i < accumulatedFrames; i++) this.renderer.render(this.frameInput(0, i));
  }

  private advance(elapsed: number): void {
    this.world.releaseRemoved();
    const steps = this.clock.advance(elapsed);
    for (let i = 0; i < steps; i++) this.run('fixed', FIXED_STEP);
    this.weather.update(this.clock.time);
    this.run('animation', elapsed);
    this.run('procedural', elapsed);
    this.run('late', elapsed);
  }

  private frameInput(dt: number, accumulation?: number): FrameInput {
    return {
      world: this.world,
      weather: this.weather,
      levels: this.levels,
      camera: this.cameraState(),
      exposureOffset: this.camera.exposureOffset,
      time: this.clock.time,
      dt,
      accumulation,
    };
  }

  private run(phase: SystemPhase, dt: number): void {
    this.systems.run(phase, this.systemContext(dt));
  }

  private systemContext(dt: number): SystemContext {
    const { world, weather, levels, clock } = this;
    return { world, weather, levels, dt, time: clock.time, alpha: clock.alpha };
  }

  private cameraState(): CameraState {
    const { position, target, fovY, focus } = this.camera;
    const { width, height } = this.options.canvas;
    return {
      position,
      focus,
      view: lookAt(position, target),
      projection: perspective((fovY * Math.PI) / 180, width / height, NEAR_PLANE),
    };
  }

  private registerBuiltins(): void {
    registerBasicShapes(this.generators);
    this.materialModels.register('standard', STANDARD_MODEL);
    for (const component of SCENE_COMPONENTS) this.factory.registerComponent(component);
    this.systems.add(snapshotSystem);
    this.systems.add(this.models.system);
    this.systems.add(animationSystem);
    this.systems.add(skeletonSystem);
    this.systems.add(transformSystem);
  }
}
