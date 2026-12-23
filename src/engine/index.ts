/** 引擎的公共接口。插件和 app 只从这里引入，不要伸手进引擎内部目录。 */
export { SHADER_HOOKS, type Plugin, type PluginContext, type ShaderHook } from './plugin.ts';

export { defineComponent, defineRuntimeComponent, World, type Entity } from './ecs/world.ts';
export { type System, type SystemContext, type SystemPhase } from './ecs/systems.ts';
export { ContentLibrary } from './content/contentLibrary.ts';
export { color, rotation, triple, type Triple } from './content/values.ts';
export { Random } from './core/random.ts';
export { FIXED_STEP } from './core/clock.ts';
export { Weather, type WeatherState } from './weather/weather.ts';

export type * from './render/feature.ts';
export { type PerTier, type QualityTier } from './render/quality.ts';
export { lookAt, perspective, Frustum, type CameraState, type View } from './render/view.ts';
export {
  GraphBuffer,
  GraphTexture,
  GraphTextureView,
  type HistoryTextures,
  type RenderGraph,
  type TextureDesc,
} from './graph/index.ts';
export type * from './graph/passTypes.ts';
export type { ShaderRef } from './gpu/preprocess.ts';

export { type MaterialModel } from './render/materials/materialModels.ts';
export type * from './assets/model.ts';
export { type ModelGenerator } from './assets/modelGenerators.ts';
