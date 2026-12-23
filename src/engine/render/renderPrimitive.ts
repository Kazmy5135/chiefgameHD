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

/** 每个蒙皮实例自己的顶点输出和骨骼矩阵。位置有两份，轮流写，另一份就是上一帧。 */
export interface SkinnedMesh {
  /** ModelAsset.skins 的下标。 */
  readonly skin: number;
  readonly palette: Float32Array<ArrayBuffer>;
  readonly paletteBuffer: GPUBuffer;
  readonly positions: readonly [GPUBuffer, GPUBuffer];
  readonly attributes: GPUBuffer;
  /** 本帧写哪一份位置。 */
  current: 0 | 1;
}
