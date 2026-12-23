import type { PackedTexture } from '../packing.ts';
import { grit, orangePeel } from './detail.ts';
import { knit, leather, weave } from './fabric.ts';
import { flow, grunge } from './masks.ts';
import { castIron, sheetMetal } from './metal.ts';
import { flesh, horn, vessels, wrinkledSkin } from './organic.ts';
import { rope, sludge, stone, wood } from './scene.ts';

/** 键是文件名；材质配置里写成 `materials/<键>`。 */
export const TEXTURE_RECIPES: Readonly<Record<string, () => PackedTexture>> = {
  grunge,
  flow,
  cast_iron: castIron,
  sheet_metal: sheetMetal,
  horn,
  flesh,
  wrinkled_skin: wrinkledSkin,
  vessels,
  wood,
  stone,
  sludge,
  rope,
  orange_peel: orangePeel,
  grit,
  leather,
  weave,
  knit,
};
