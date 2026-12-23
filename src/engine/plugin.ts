import type { ModelGenerators } from './assets/modelGenerators.ts';
import type { ContentLibrary } from './content/contentLibrary.ts';
import type { Random } from './core/random.ts';
import type { SystemScheduler } from './ecs/systems.ts';
import type { ComponentType, Entity, World } from './ecs/world.ts';
import type { RenderFeature } from './render/feature.ts';
import type { MaterialModels } from './render/materials/materialModels.ts';
import type { QualityTier } from './render/quality.ts';
import type { EntityConfig } from './scene/sceneConfig.ts';
import type { TextureCache } from './render/materials/textureCache.ts';

/**
 * 引擎的扩展点。每个插件一个目录，互不引用；要交换数据就经过引擎：
 * 组件、天气、渲染图共享资源、着色器钩子。
 */
export interface Plugin {
  readonly name: string;
  setup(context: PluginContext): void | Promise<void>;
}

/** 场景配置里的一个实体；没有组件或子实体时可以不写。 */
export type EntityInput = Partial<EntityConfig>;

/** 插件在 setup 里能登记的东西，都在加载场景之前生效。 */
export interface PluginContext {
  readonly device: GPUDevice;
  readonly tier: QualityTier;
  readonly world: World;
  readonly content: ContentLibrary;
  readonly systems: SystemScheduler;
  readonly random: Random;
  /** 读 public/assets/ 下的图片（PNG、WebP、KTX2）。材质的贴图写在材质配置里，不用自己读。 */
  readonly textures: Pick<TextureCache, 'load' | 'loadArray'>;
  /** 材质模型：一段算表面属性的 WGSL 加它的默认参数。 */
  readonly materialModels: MaterialModels;
  /** 程序化模型：给定参数生成网格，场景配置里用 `generator` 引用。 */
  readonly modelGenerators: ModelGenerators;
  /** 让组件能写进场景和预制体配置。 */
  registerComponent(component: ComponentType<unknown>): void;
  addFeature(feature: RenderFeature): void;
  /** 运行中造实体，写法和场景配置一样；模型会自动加载。 */
  spawn(config: EntityInput, parent?: Entity): Entity;
  /** 连同子实体一起销毁。 */
  despawn(entity: Entity): void;
  /** 替换引擎预留的着色器片段，见 SHADER_HOOKS。 */
  setShaderHook(hook: ShaderHook, path: string): void;
}

/** 预留的着色器钩子和它们的默认实现（什么都不做）。 */
export const SHADER_HOOKS = {
  /** `fn applyWeather(surface: Surface, input: SurfaceInput) -> Surface`，所有材质写 GBuffer 前经过它。 */
  SURFACE_WEATHER: 'engine/shaders/hooks/surface_weather.wgsl',
} as const;
export type ShaderHook = keyof typeof SHADER_HOOKS;
