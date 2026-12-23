import type { Plugin } from '#engine';

/** 材质模型和 WGSL 图案库。 */
export const materialsPlugin: Plugin = {
  name: 'materials',
  setup: ({ materialModels }) => {
    materialModels.register('aged_metal', {
      shader: 'plugins/materials/shaders/aged_metal.wgsl',
      params: {
        baseColor: [0.4, 0.2, 0.12],
        agedColor: [0.03, 0.02, 0.01],
        roughness: 0.5,
        wear: 0.5,
        scale: 2,
      },
    });
    materialModels.register('wood', {
      shader: 'plugins/materials/shaders/wood.wgsl',
      params: { lightColor: [0.15, 0.09, 0.05], darkColor: [0.03, 0.02, 0.01], roughness: 0.8 },
    });
  },
};
