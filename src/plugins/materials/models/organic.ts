import {
  defineModel,
  GRIME_DEFAULTS,
  hex,
  SCULPTED_TEXTURES,
  RUNS_DEFAULTS,
  SURFACE_DEFAULTS,
  WEAR_DEFAULTS,
} from './define.ts';

/** 角质：甲壳、足、钳、刺。 */
export const keratin = defineModel(
  'keratin',
  {
    ...SURFACE_DEFAULTS,
    ...RUNS_DEFAULTS,
    ...WEAR_DEFAULTS,
    ...GRIME_DEFAULTS,
    baseColor: hex('#33211E'),
    roughness: 0.6,
    youngColor: hex('#7A4630'),
    bandAmount: 0.3,
    thinTint: 0.75,
    flakeColor: hex('#6E5A48'),
    flakeAmount: 0,
    jointColor: hex('#7A2A1C'),
    jointAmount: 0,
    translucency: 0.5,
  },
  SCULPTED_TEXTURES,
);

/** 湿肉和皮。 */
export const flesh = defineModel(
  'flesh',
  {
    ...SURFACE_DEFAULTS,
    baseColor: hex('#6B1F1C'),
    roughness: 0.25,
    deepColor: hex('#2E0A0C'),
    deepAmount: 0.6,
    raisedColor: hex('#C9A48E'),
    raisedLevel: 0.7,
    raisedAmount: 0,
    raisedRoughness: 0.3,
    flushColor: hex('#8E2A20'),
    flushAmount: 0,
    peelColor: hex('#C8BBA6'),
    peelAmount: 0,
    translucency: 0.6,
    twitchStrength: 0,
    twitchPeriod: 3,
    glowColor: hex('#FFB04A'),
    glowLuminance: 0,
    glowRimColor: hex('#D0662A'),
    glowFocus: 0,
    vesselColor: hex('#7A2A1C'),
    vesselAmount: 0,
    vesselTile: 0.4,
  },
  { ...SCULPTED_TEXTURES, vesselMap: { fallback: 'black' } },
);
