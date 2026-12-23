import { color, type MaterialModel } from '#engine';

type Textures = NonNullable<MaterialModel['textures']>;

/** sRGB 十六进制颜色转线性，写法和材质 JSON 一致。 */
export function hex(value: string): readonly number[] {
  return color.parse(value);
}

type Params = MaterialModel['params'];

/** 着色器和模型同名。贴图必须由材质配置给全：1×1 的占位图只保证漏写时不至于画不出来。 */
export function defineModel(shader: string, params: Params, textures: Textures): MaterialModel {
  return { shader: `plugins/materials/shaders/${shader}.wgsl`, params, textures };
}

/** 大多数模型都有的三张：自己的起伏、通用脏污、顺重力的流痕。 */
export const MASK_TEXTURES: Textures = {
  grungeMap: { fallback: 'black' },
  flowMap: { fallback: 'black' },
};
export const LAYERED_TEXTURES: Textures = { reliefMap: { fallback: 'black' }, ...MASK_TEXTURES };

/** 模型自己的烘焙贴图，define `BAKED` 打开时才有；由模型文件给，不写在材质配置里。 */
export const BAKED_TEXTURES: Textures = {
  bakedNormalMap: { fallback: 'flatNormal' },
  bakedMaskMap: { fallback: 'black' },
};
export const SCULPTED_TEXTURES: Textures = { ...LAYERED_TEXTURES, ...BAKED_TEXTURES };

/** 各模型共用的底子。覆盖率默认都是 0：材质配置写了哪层才有哪层。 */
export const SURFACE_DEFAULTS = {
  toneRange: 0.6,
  roughnessRange: 0.3,
  reliefTile: 1,
  reliefStrength: 0.3,
  cavityDepth: 0.4,
  grungeTile: 1.6,
  flowTile: 1.8,
} as const;

/** 近看的细颗粒，见 lib/detail.wgsl。强度 0 时不采样。 */
export const DETAIL_DEFAULTS = {
  detailTile: 0.4,
  detailStrength: 0,
  detailRoughness: 0,
} as const;
export const DETAIL_TEXTURE: Textures = { detailMap: { fallback: 'black' } };

export const RUNS_DEFAULTS = {
  runsTint: hex('#C4BFBB'),
  runsRoughness: -0.1,
  runsAmount: 0,
} as const;

export const WEAR_DEFAULTS = {
  wearColor: hex('#B8B0A6'),
  wearRoughness: 0.35,
  wearAmount: 0,
} as const;

export const GRIME_DEFAULTS = {
  grimeColor: hex('#14100D'),
  grimeRoughness: 0.85,
  grimeAmount: 0,
} as const;

export const DUST_DEFAULTS = {
  dustColor: hex('#6B6257'),
  dustAmount: 0,
} as const;
