import type { Plugin, RenderFeature } from '#engine';
export const lightingGiPlugin: Plugin = {
  name: 'lighting-gi',
  setup: (context) => context.addFeature(createAmbientOcclusion()),
};
function createAmbientOcclusion(): RenderFeature {
  return {
    name: 'gi.ao',
    stages: {
      indirect: (graph) => {
        const output = graph.texture('gi.ao', { format: 'r8unorm', size: 'half' });
        const history = graph.history('gi.aoHistory', { format: 'r8unorm', size: 'half' });
        graph.compute({
          name: 'gi.ao',
          shader: { path: 'plugins/lighting-gi/shaders/ao.wgsl' },
          bindings: {
            output,
            historyOutput: history.current,
            previous: history.previous,
            params: { radius: 0.5, valid: history.valid ? 1 : 0 },
          },
          dispatch: { over: output },
        });
        graph.shared.ambientOcclusion = output;
      },
    },
  };
}
