/** 引擎的公共接口。插件和 app 只从这里引入，不要伸手进引擎内部目录。 */
export { Engine, type CameraPose, type EngineOptions } from './engine.ts';
export { createGpu, type Gpu } from './gpu/device.ts';
export { DebugPanel } from './debug/debugPanel.ts';
export {
  SHADER_HOOKS,
  type EntityInput,
  type Plugin,
  type PluginContext,
  type ShaderHook,
} from './plugin.ts';

export { defineComponent, defineRuntimeComponent, World, type Entity } from './ecs/world.ts';
export {
  Animator,
  Attachment,
  Emitter,
  InstanceParams,
  Interpolated,
  Light,
  Model,
  ModelInstance,
  Name,
  Parent,
  Shelter,
  Slot,
  Solid,
  Transform,
  Walkable,
  WorldMatrix,
  type ModelInstanceData,
  type WorldMatrixData,
} from './scene/components.ts';
export { findGround, isSheltered, isSolid, type GroundHit } from './scene/volumes.ts';
export { type System, type SystemContext, type SystemPhase } from './ecs/systems.ts';
export { ContentLibrary } from './content/contentLibrary.ts';
export { color, rotation, triple, type Triple } from './content/values.ts';
export { Random } from './core/random.ts';
export { FIXED_STEP } from './core/clock.ts';
export { waterDepthAt, type Levels } from './scene/levels.ts';
export { sceneConfig } from './scene/sceneConfig.ts';
export { Weather, type WeatherState } from './weather/weather.ts';

export type * from './render/feature.ts';
export { FrameBudget, NO_THRIFT, THRIFT_LADDER, type Economy, type Thrift } from './render/frameBudget.ts';
export { QUALITY_TIERS, type PerTier, type QualityTier } from './render/quality.ts';
export { lookAt, perspective, Frustum, type CameraState, type View, type ViewSize } from './render/view.ts';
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
export { type TextureRecord } from './render/materials/textureUsage.ts';
export type * from './assets/model.ts';
export { GeometryBuilder, singleNodeModel, computeNormals, computeTangents } from './assets/geometry.ts';
export { type ModelGenerator } from './assets/modelGenerators.ts';
