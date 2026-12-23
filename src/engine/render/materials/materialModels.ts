import type { UniformValue } from '../../gpu/structLayout.ts';

/**
 * 材质模型：一段 WGSL，给出 `struct MaterialParams`、贴图声明和
 * `fn evaluateSurface(input: SurfaceInput) -> Surface`，见 docs/ARCHITECTURE.md「材质」。
 */
export interface MaterialModel {
  readonly shader: string;
  /** 这段 WGSL 里还有 `fn displace(input: DisplaceInput) -> vec3f`：顶点自己会动，如随风摆的草。 */
  readonly displaces?: boolean;
  /** MaterialParams 每个成员的默认值；材质配置只写要改的。 */
  readonly params: Readonly<Record<string, UniformValue>>;
  /** 每个贴图变量的格式和没指定时的替代。 */
  readonly textures?: Readonly<Record<string, TextureSlot>>;
}

export interface TextureSlot {
  readonly fallback: BuiltinTexture;
  /** 颜色贴图为 true；法线、粗糙度等数据贴图不写。 */
  readonly srgb?: boolean;
}

/** 1×1 的内置贴图。 */
export type BuiltinTexture = 'white' | 'black' | 'flatNormal';

/** 材质模型登记了这两个贴图槽，就表示它在 define `BAKED` 下会读模型自带的烘焙贴图。 */
export function acceptsBakedMaps({ textures = {} }: MaterialModel): boolean {
  return 'bakedNormalMap' in textures && 'bakedMaskMap' in textures;
}

export class MaterialModels {
  private readonly models = new Map<string, MaterialModel>();

  register(name: string, model: MaterialModel): void {
    if (this.models.has(name)) throw new Error(`材质模型 ${name} 重复登记`);
    this.models.set(name, model);
  }

  get(name: string): MaterialModel {
    const model = this.models.get(name);
    if (!model) throw new Error(`没有材质模型 ${name}，已有：${[...this.models.keys()].join('、')}`);
    return model;
  }

  get names(): string[] {
    return [...this.models.keys()];
  }
}

/** 引擎自带的通用材质。 */
export const STANDARD_MODEL: MaterialModel = {
  shader: 'engine/render/materials/shaders/standard.wgsl',
  params: {
    baseColor: [1, 1, 1],
    opacity: 1,
    emissive: [0, 0, 0],
    roughness: 1,
    metallic: 0,
    normalStrength: 1,
    shadingParam: 0,
    shadingModel: 0,
  },
  textures: {
    baseColorMap: { fallback: 'white', srgb: true },
    normalMap: { fallback: 'flatNormal' },
    ormMap: { fallback: 'white' },
    emissiveMap: { fallback: 'white', srgb: true },
  },
};
