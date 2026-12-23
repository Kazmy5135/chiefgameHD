import type { Plugin } from '#engine';
export const vfxPlugin: Plugin = {
  name: 'vfx',
  setup: (context) =>
    context.addFeature({
      name: 'vfx.fog',
      stages: {
        volumetrics: (graph, frame) => {
          const fogVolume = graph.texture('vfx.fog', {
            format: 'rgba16float',
            size: [160, 90],
            layers: 64,
            dimension: '3d',
          });
          graph.compute({
            name: 'vfx.fog',
            shader: { path: 'plugins/vfx/shaders/fog_volume.wgsl' },
            bindings: { output: fogVolume },
            dispatch: { over: fogVolume },
          });
          graph.shared.fogVolume = fogVolume;
          const source = graph.copy('vfx.fogSource', frame.targets.hdr);
          const output = graph.texture('vfx.fogged', { format: 'rgba16float', size: 'full' });
          graph.compute({
            name: 'vfx.applyFog',
            shader: { path: 'plugins/vfx/shaders/apply_fog.wgsl' },
            bindings: { source, output },
            dispatch: { over: output },
          });
          frame.targets.hdr = output;
        },
      },
    }),
};
