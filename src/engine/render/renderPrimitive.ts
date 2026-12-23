import type { Material } from './materials/materialLibrary.ts';
import type { MeshBuffers } from './meshBuffers.ts';

/** 模型实例里的一次绘制：一段网格、一个材质、挂在哪个节点上。 */
export interface RenderPrimitive {
  readonly mesh: MeshBuffers;
  readonly material: Material;
  readonly node: number;
  readonly castShadow: boolean;
  readonly skinned: SkinnedMesh | undefined;
}

/** 一个实例的一副骨架的蒙皮矩阵，用这副骨架的网格共用。 */
export interface SkinPalette {
  /** ModelAsset.skins 的下标。 */
  readonly skin: number;
  readonly matrices: Float32Array<ArrayBuffer>;
  readonly buffer: GPUBuffer;
}

/** 每个蒙皮实例自己的顶点输出。位置有两份，轮流写，另一份就是上一帧。 */
export interface SkinnedMesh {
  readonly palette: SkinPalette;
  readonly positions: readonly [GPUBuffer, GPUBuffer];
  readonly attributes: GPUBuffer;
  /** 本帧写哪一份位置。 */
  current: 0 | 1;
  /** 最近一次写是在第几帧。中间断过，另一份就不是上一帧。 */
  lastFrame: number | undefined;
}
