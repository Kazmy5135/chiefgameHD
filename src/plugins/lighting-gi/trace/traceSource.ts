import type { Mat4 } from 'wgpu-matrix';
import type { Entity, ModelAsset, Triple } from '#engine';

/** 光线命中时用的平均表面，不跑完整材质。 */
export interface TracedSurface {
  /** 线性底色；金属就是它的反射色。 */
  readonly albedo: Triple;
  /** 尼特。 */
  readonly emissive: Triple;
  /** 这块自发光旁边已经另外摆了灯，漫反射全局光照不能再算一遍。 */
  readonly emissiveIsLit: boolean;
}

/** 场景里一个会被光线打到的模型。 */
export interface TracedModel {
  readonly key: Entity;
  readonly model: ModelAsset;
  readonly world: Mat4;
  /** 节点会动时，各节点当前在模型空间的矩阵，每个 16 个数；没有就是静止的整块。 */
  readonly pose?: Float32Array;
  /** 模型里的材质名 → 表面。没列出的材质（半透明）光线直接穿过。换材质时要换一个新的 Map。 */
  readonly surfaces: ReadonlyMap<string, TracedSurface>;
}

/** 一盏灯，已换到世界空间。单位和 engine/shaders/light_types.wgsl 一致。 */
export interface TracedLight {
  readonly kind: 'point' | 'spot' | 'rect';
  readonly position: ArrayLike<number>;
  readonly direction: ArrayLike<number>;
  readonly intensity: Triple;
  readonly range: number;
  /** 聚光灯的内外半角，弧度。 */
  readonly cone?: readonly [inner: number, outer: number];
}

/** 间接光需要从引擎知道的全部东西。引擎接口变动时只改实现它的那个文件。 */
export interface TraceSource {
  models(): Iterable<TracedModel>;
  /** 全场的灯，包括画面外的。 */
  lights(): readonly TracedLight[];
}
