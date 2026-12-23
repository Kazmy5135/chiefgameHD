import { mat4 } from 'wgpu-matrix';
import type { Plugin } from '#engine';
const water = { path: 'plugins/water-rain/shaders/water.wgsl' };
export const waterRainPlugin: Plugin = {
  name: 'water-rain',
  setup: (context) => {
    context.setShaderHook('SURFACE_WEATHER', 'plugins/water-rain/shaders/surface_weather.wgsl');
    context.addFeature({
      name: 'water',
      stages: {
        shadows: (graph, frame) => {
          const view = mat4.lookAt([0, 60, 0], [0, 0, 0], [0, 0, -1]);
          const projection = mat4.ortho(-60, 60, -60, 60, 80, 0);
          const shelter = frame.createView({ position: [0, 60, 0], view, projection });
          const rainShelter = graph.texture('water.shelter', { format: 'depth32float', size: [1024, 1024] });
          graph.raster({
            name: 'water.shelter',
            shader: frame.scene.shaderFor('depth'),
            color: [],
            depth: { target: rainShelter, clear: 0 },
            frameGroup: shelter.frameGroup,
            draw: (pass) => frame.scene.draw(pass, { pass: 'depth', view: shelter }),
          });
          graph.shared.rainShelter = rainShelter;
          graph.shared.rainShelterView = { matrix: [...shelter.viewProjection] };
        },
        water: (graph, frame) => {
          const background = graph.copy('water.background', frame.targets.hdr);
          const sceneDepth = graph.copy('water.sceneDepth', frame.targets.depth);
          graph.raster({
            name: 'water.surface',
            shader: water,
            bindings: { background, sceneDepth },
            color: [{ target: frame.targets.hdr }, { target: frame.targets.motion }],
            depth: { target: frame.targets.depth },
            draw: ({ encoder, setPipeline }) => {
              setPipeline({ shader: water });
              encoder.draw(6);
            },
          });
        },
      },
    });
  },
};
