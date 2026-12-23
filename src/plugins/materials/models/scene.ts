import type { MaterialModel } from '#engine';
import {
  DETAIL_DEFAULTS,
  DETAIL_TEXTURE,
  defineModel,
  DUST_DEFAULTS,
  GRIME_DEFAULTS,
  LAYERED_TEXTURES,
  hex,
  SCULPTED_TEXTURES,
  RUNS_DEFAULTS,
  SURFACE_DEFAULTS,
  WEAR_DEFAULTS,
} from './define.ts';

/** 木料：栈道、柱子、棚架、桶。 */
export const timber = defineModel(
  'timber',
  {
    ...SURFACE_DEFAULTS,
    ...DETAIL_DEFAULTS,
    ...WEAR_DEFAULTS,
    ...DUST_DEFAULTS,
    baseColor: hex('#5A4030'),
    roughness: 0.75,
    grainColor: hex('#2A1C14'),
    grainAmount: 0.7,
    bleachColor: hex('#7A7066'),
    bleachAmount: 0,
    charColor: hex('#15110F'),
    charAmount: 0,
    nailColor: hex('#16161A'),
    pieceRange: 0.8,
    runsTint: RUNS_DEFAULTS.runsTint,
    runsAmount: 0,
    tarColor: hex('#0C0A09'),
    tarRoughness: 0.35,
    tarAmount: 0,
  },
  SCULPTED_TEXTURES,
);

/** 石头、淤泥、焦油、橡胶。 */
export const mineral = defineModel(
  'mineral',
  {
    ...SURFACE_DEFAULTS,
    ...DETAIL_DEFAULTS,
    ...RUNS_DEFAULTS,
    ...WEAR_DEFAULTS,
    ...GRIME_DEFAULTS,
    ...DUST_DEFAULTS,
    baseColor: hex('#6A665E'),
    roughness: 0.8,
    patchColor: hex('#4E4A40'),
    patchAmount: 0.3,
    pieceRange: 0.6,
    glossRoughness: 0.3,
    glossAmount: 0,
    seamDepth: 1,
    slimeColor: hex('#2A2A1C'),
    slimeRoughness: 0.35,
    slimeAmount: 0,
  },
  { ...SCULPTED_TEXTURES, ...DETAIL_TEXTURE },
);

/** 绳索。 */
export const fiber = defineModel(
  'fiber',
  {
    baseColor: hex('#8A7452'),
    roughness: 0.88,
    frayedColor: hex('#B8A580'),
    tarColor: hex('#14100D'),
    tarRoughness: 0.45,
    tarAmount: 0,
    toneRange: 0.7,
    reliefStrength: 0.8,
    cavityDepth: 0.8,
    fuzz: 0.5,
    grungeTile: 1.2,
    flowTile: 1.2,
    grimeColor: GRIME_DEFAULTS.grimeColor,
    grimeAmount: 0,
  },
  LAYERED_TEXTURES,
);

/** 草叶、芦苇：单层面片，双面在材质配置里开。 */
export const foliage: MaterialModel = {
  ...defineModel(
    'foliage',
    {
      rootColor: hex('#2C2A18'),
      leafColor: hex('#6A7232'),
      dryColor: hex('#A8965A'),
      dryAmount: 0.3,
      pieceRange: 0.6,
      veinRange: 0.5,
      roughness: 0.5,
      translucency: 0.5,
      grungeTile: 0.12,
      swayReach: 0.05,
      swayPeriod: 1.6,
    },
    { grungeMap: { fallback: 'black' } },
  ),
  displaces: true,
};
