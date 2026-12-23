import { defineModel, GRIME_DEFAULTS, hex, MASK_TEXTURES } from './define.ts';

/** 脏玻璃：观察窗、玻璃管、灯罩。 */
export const glass = defineModel(
  'glass',
  {
    ...GRIME_DEFAULTS,
    transmission: hex('#C98A35'),
    thickness: 1,
    bodyAmount: 0.3,
    roughness: 0.1,
    scaleColor: hex('#A89878'),
    scaleRoughness: 0.8,
    scaleAmount: 0.15,
    scaleLine: 0,
    scaleLineWidth: 0,
    runsAmount: 0.2,
    grungeTile: 0.5,
    flowTile: 0.6,
    glowColor: hex('#FFB04A'),
    glowLuminance: 0,
    glowFocus: 0,
    glowRange: 1,
    interiorAmount: 0,
    interiorDepth: 0.15,
  },
  MASK_TEXTURES,
);

/** 竖瞳眼珠。 */
export const eye = defineModel(
  'eye',
  {
    irisColor: hex('#C98A35'),
    innerColor: hex('#FFB04A'),
    rimColor: hex('#2A0E06'),
    scleraColor: hex('#B89A72'),
    flushColor: hex('#9A4A3C'),
    flushAmount: 0.8,
    flushReach: 3.2,
    veinColor: hex('#7A1C18'),
    veinAmount: 0.8,
    irisDepth: 0.14,
    pupilWidth: 0.16,
    pupilHeight: 0.86,
    pupilRound: 0,
    corneaBulge: 0.45,
    roughness: 0.07,
    glowLuminance: 600,
    pulseAmount: 0,
    pulsePeriod: 4,
  },
  { ...MASK_TEXTURES, vesselMap: { fallback: 'black' } },
);

/** 灯火。 */
export const flame = defineModel(
  'flame',
  {
    coreColor: hex('#FFD9A0'),
    tipColor: hex('#FF8A2E'),
    rootColor: hex('#2A3A80'),
    luminance: 9000,
    riseSpeed: 0.7,
    flickerAmount: 0.35,
  },
  { grungeMap: { fallback: 'black' } },
);

/** 炉膛里的火：炭块和火舌。 */
export const ember = defineModel(
  'ember',
  {
    emberColor: hex('#C02A08'),
    fireColor: hex('#FF6A18'),
    hotColor: hex('#FFB347'),
    luminance: 8,
    contrast: 2,
    crustAmount: 0.3,
    riseSpeed: 0.25,
    grungeTile: 1.2,
  },
  { grungeMap: { fallback: 'black' } },
);
