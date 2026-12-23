import type { World } from '../ecs/world.ts';
import type { GraphBuffer, GraphTexture, RasterContext, RenderGraph } from '../graph/index.ts';
import type { ShaderRef } from '../gpu/preprocess.ts';
import type { Levels } from '../scene/levels.ts';
import type { Weather } from '../weather/weather.ts';
import type { Economy } from './frameBudget.ts';
import type { QualityTier } from './quality.ts';
import type { CameraState, View, ViewSize } from './view.ts';

/**
 * 一帧里渲染模块可以插入的位置，按此顺序执行。引擎自己的 pass 也在这些阶段里，且先于插件。
 *   simulate    显卡上的模拟：蒙皮、粒子、水波
 *   shadows     级联阴影、局部灯阴影、挡雨深度图
 *   geometry    写 GBuffer
 *   surface     改 GBuffer：贴花、涟漪法线
 *   indirect    环境遮蔽、全局光照、反射
 *   lighting    合成直接光和间接光，画天空
 *   water       水面（可读不透明物的颜色和深度）
 *   volumetrics 体积雾、光柱
 *   transparent 半透明物、粒子、雨丝
 *   post        时域抗锯齿、泛光、曝光、色调映射
 */
export const RENDER_STAGES = [
  'simulate',
  'shadows',
  'geometry',
  'surface',
  'indirect',
  'lighting',
  'water',
  'volumetrics',
  'transparent',
  'post',
] as const;
export type RenderStage = (typeof RENDER_STAGES)[number];

export type StageCallback = (graph: RenderGraph, frame: FrameContext) => void;

/** 渲染模块：在需要的阶段登记自己的 pass。 */
export interface RenderFeature {
  readonly name: string;
  readonly stages: Partial<Record<RenderStage, StageCallback>>;
  /** 重新加载场景时调用：自己持有的跨帧状态（粒子池、探针）回到初始。graph.history 由引擎清，不用管。 */
  reset?(): void;
  /**
   * 模型都到位了，做完画第一帧之前要准备的事再返回，如在 Worker 里建光追树。加载场景时在 reset 之后调；
   * 截图模拟完几秒、刷出新模型后会再调，没有新东西就立刻返回。
   */
  prepare?(): Promise<void>;
  /**
   * 开场调一次。有些 pass 要等有了粒子、下了暴雨才登记，在这里照它们最全的样子登记一遍：
   * 这张图不会执行，只用来提前编好管线，第一次真的用到时就不会顿。
   */
  rehearse?: StageCallback;
}

/** 当前帧的上下文，每帧新建。 */
export interface FrameContext {
  readonly device: GPUDevice;
  readonly world: World;
  readonly weather: Weather;
  readonly levels: Levels;
  readonly tier: QualityTier;
  /** 帧率不够时要省到第几档；截图和测量时总是 0。 */
  readonly economy: Economy;
  readonly view: View;
  readonly time: number;
  readonly dt: number;
  /** 亮度乘它得到写进 HDR 的数值，和着色器里的 frame.exposure 相同。 */
  readonly exposure: number;
  readonly frameIndex: number;
  /** 截图累积：从 0 数起的第几帧；没在累积时为 undefined。此时场景静止，时域滤波应改成求平均。 */
  readonly accumulation: number | undefined;
  readonly targets: FrameTargets;
  readonly scene: SceneDrawer;
  /** 造一个别的视角（平面反射、挡雨深度），它的 frameGroup 交给 pass。size 是画到多大的目标上，默认主画面。 */
  createView(camera: CameraState, size?: ViewSize): View;
  /**
   * 按别的视角重新给灯分簇，shadows 阶段之后可用。用那个视角画 forward 时必须把结果绑成 `clusters`，
   * 否则会按主相机的格子查灯：`bindings: { clusters: frame.clusterLights(graph, view) }`。
   */
  clusterLights(graph: RenderGraph, view: View): GraphBuffer;
}

/** 主流程的几张目标。阶段之间换成新纹理时，直接改这里的引用。 */
export interface FrameTargets {
  readonly depth: GraphTexture;
  readonly motion: GraphTexture;
  /** 线性、已乘曝光的场景颜色，lighting 之后才有内容。 */
  hdr: GraphTexture;
}

/**
 * depth   只写深度，用于各种阴影
 * gbuffer 不透明物
 * forward 直接出颜色：半透明物、平面反射
 */
export type ScenePass = 'depth' | 'gbuffer' | 'forward';

/** 把场景里的网格画进一个光栅 pass。 */
export interface SceneDrawer {
  /** 不会动的物体有增减、或其中哪个动了，就加一。只画静物的图（挡雨深度、光追结构）靠它判断要不要重画。 */
  readonly staticVersion: number;
  /** 这类 pass 应该填给 `graph.raster({ shader })` 的着色器。 */
  shaderFor(pass: ScenePass): ShaderRef;
  draw(context: RasterContext, options: SceneDrawOptions): void;
  /** 画这个视角的阴影会画到哪些东西，逐项相同就不必重画；有会动的返回 undefined。 */
  stillCasters(view: View): readonly unknown[] | undefined;
}

export interface SceneDrawOptions {
  readonly pass: ScenePass;
  readonly view: View;
  /** opaque 默认；transparent 只画半透明材质，由远到近。 */
  readonly set?: 'opaque' | 'transparent';
}
