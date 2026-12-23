import type { MaterialConfig } from '../render/materials/materialConfig.ts';

/** 模型在内存里的统一格式。glTF 和程序化生成器都产出它，渲染、蒙皮、光追只认它。 */
export interface ModelAsset {
  readonly name: string;
  readonly nodes: readonly ModelNode[];
  readonly skins: readonly Skin[];
  readonly clips: ReadonlyMap<string, AnimationClip>;
  /** 模型文件自带的材质；程序化模型为空。 */
  readonly materials: ReadonlyMap<string, MaterialConfig>;
  /** 材质名 → 随模型烘好的贴图，和材质库的配置合起来用。 */
  readonly baked?: ReadonlyMap<string, BakedMaps>;
}

/** 按 atlasUvs 铺的两张图，见 docs/ARCHITECTURE.md「烘焙贴图」。 */
export interface BakedMaps {
  /** 切线空间法线，只有大形起伏。 */
  readonly normal: Blob;
  /** 四个遮罩，含义和顶点色相同。 */
  readonly masks: Blob;
}

export interface ModelNode {
  readonly name: string;
  /** 父节点下标，-1 是根。父节点总排在子节点前面。 */
  readonly parent: number;
  readonly translation: ArrayLike<number>;
  /** 四元数 xyzw。 */
  readonly rotation: ArrayLike<number>;
  readonly scale: ArrayLike<number>;
  readonly primitives: readonly MeshPrimitive[];
  /** 同一个网格更粗的几级，由细到粗。光追和碰撞只用 primitives。 */
  readonly lods?: readonly ModelLod[];
  /** 指向 ModelAsset.skins；没有蒙皮则为 undefined。 */
  readonly skin?: number;
}

/** 网格的一级简化。primitives 为空表示到这一级就不画了。 */
export interface ModelLod {
  /** 和最细一级最多差多少，米。 */
  readonly error: number;
  readonly primitives: readonly MeshPrimitive[];
}

/** 一段网格配一种材质。顶点数据留在内存里，供光追建 BVH、做碰撞用。 */
export interface MeshPrimitive {
  readonly positions: Float32Array<ArrayBuffer>;
  readonly normals: Float32Array;
  /** xyz 是切线，w 是副切线方向（±1）。 */
  readonly tangents: Float32Array;
  readonly uvs: Float32Array;
  /** 第二套 UV：不重叠、在 0–1 内，烘焙贴图用。 */
  readonly atlasUvs?: Float32Array;
  /** 线性 RGBA，0–1；含义由材质模型决定（磨损、积灰等遮罩）。 */
  readonly colors?: Float32Array;
  readonly indices: Uint32Array<ArrayBuffer>;
  /** 每个顶点 4 根骨头：下标和权重。 */
  readonly joints?: Uint16Array;
  readonly weights?: Float32Array;
  /** 材质配置名（content/materials/ 下）或本模型自带材质的名字。 */
  readonly material: string;
}

export interface Skin {
  /** 每根骨头对应的节点下标。 */
  readonly joints: readonly number[];
  /** 逐骨头的逆绑定矩阵，连续存放，每个 16 个数。 */
  readonly inverseBindMatrices: Float32Array;
}

export interface AnimationClip {
  readonly name: string;
  readonly duration: number;
  readonly channels: readonly AnimationChannel[];
}

export interface AnimationChannel {
  readonly node: number;
  readonly path: 'translation' | 'rotation' | 'scale';
  readonly interpolation: 'LINEAR' | 'STEP';
  readonly times: ArrayLike<number>;
  readonly values: ArrayLike<number>;
}
