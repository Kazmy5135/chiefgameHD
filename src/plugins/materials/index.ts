import type { Plugin } from '#engine';
import { MATERIAL_MODELS } from './models/index.ts';
import { materialSample } from './samples/index.ts';

/** 材质模型、WGSL 图案库和陈列用的样件。 */
export const materialsPlugin: Plugin = {
  name: 'materials',
  setup: ({ materialModels, modelGenerators }) => {
    for (const [name, model] of Object.entries(MATERIAL_MODELS)) materialModels.register(name, model);
    modelGenerators.register('material_sample', materialSample);
  },
};
