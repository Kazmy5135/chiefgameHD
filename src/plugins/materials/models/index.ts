import type { MaterialModel } from '#engine';
import { ember, eye, flame, glass } from './glass.ts';
import { fabric, skin } from './human.ts';
import { layeredMetal } from './metal.ts';
import { flesh, keratin } from './organic.ts';
import { fiber, foliage, mineral, timber } from './scene.ts';

/** 键是材质配置里 `model` 写的名字。每个参数的含义写在着色器的 MaterialParams 旁边。 */
export const MATERIAL_MODELS: Readonly<Record<string, MaterialModel>> = {
  layered_metal: layeredMetal,
  keratin,
  flesh,
  glass,
  eye,
  flame,
  ember,
  timber,
  mineral,
  fiber,
  foliage,
  fabric,
  skin,
};
