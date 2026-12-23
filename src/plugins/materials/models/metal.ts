import {
  defineModel,
  DUST_DEFAULTS,
  GRIME_DEFAULTS,
  hex,
  SCULPTED_TEXTURES,
  RUNS_DEFAULTS,
  SURFACE_DEFAULTS,
  WEAR_DEFAULTS,
} from './define.ts';

/** 旧金属：铸铁、铜板、黄铜、铁皮、搪瓷。 */
export const layeredMetal = defineModel(
  'layered_metal',
  {
    ...SURFACE_DEFAULTS,
    ...RUNS_DEFAULTS,
    ...WEAR_DEFAULTS,
    ...GRIME_DEFAULTS,
    ...DUST_DEFAULTS,
    baseColor: hex('#5A5652'),
    roughness: 0.55,
    metallic: 1,
    paintColor: hex('#3A3D38'),
    paintRoughness: 0.5,
    paintMetallic: 0,
    paintEdge: 0.015,
    paintAmount: 0,
    oxideCrust: hex('#3A1E12'),
    oxideBloom: hex('#8A4A22'),
    oxideAmount: 0,
    oxideRunsAmount: 0,
    oxideCling: 0,
    heatColor: hex('#FF5A1E'),
    heatLuminance: 9,
    heatAmount: 0,
  },
  SCULPTED_TEXTURES,
);
