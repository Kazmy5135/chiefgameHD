import type { Mat4 } from 'wgpu-matrix';
import type { Entity, ModelAsset, Triple } from '#engine';

/** 场景里一个会被光线打到的模型。 */
export interface TracedModel {
  readonly key: Entity;
  readonly model: ModelAsset;
  readonly world: Mat4;
  /** 各节点当前在模型空间的矩阵；没有就是静止的整块。 */
  readonly pose?: readonly Mat4[];
  /** 材质替换表：模型里的材质名 → 实际用的材质配置名。 */
  readonly materials?: Readonly<Record<string, string>>;
}

/** 光线命中时用的平均表面，不跑完整材质。 */
export interface SurfaceAverage {
  /** 线性底色；金属就是它的反射色。 */
  readonly albedo: Triple;
  readonly roughness: number;
  readonly metallic: number;
  /** 尼特。 */
  readonly emissive: Triple;
  /** 这块自发光旁边已经另外摆了灯，漫反射全局光照不能再算一遍。 */
  readonly emissiveIsLit: boolean;
}

/** 光追需要从引擎知道的全部东西。引擎接口变动时只改实现它的那个适配文件。 */
export interface TraceSource {
  models(): Iterable<TracedModel>;
  materialAverage(name: string): SurfaceAverage;
}
