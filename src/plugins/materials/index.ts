import type { Plugin } from '#engine';
import { MATERIAL_MODELS } from './models/index.ts';

/** 材质模型和 WGSL 图案库。 */
export const materialsPlugin: Plugin = {
  name: 'materials',
  setup: ({ materialModels }) => {
    for (const [name, model] of Object.entries(MATERIAL_MODELS)) materialModels.register(name, model);
  },
};
