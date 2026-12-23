import {
  DETAIL_DEFAULTS,
  DETAIL_TEXTURE,
  defineModel,
  GRIME_DEFAULTS,
  hex,
  SCULPTED_TEXTURES,
  SURFACE_DEFAULTS,
} from './define.ts';

/** 衣服：皮、粗布、针织、毛发。`fuzz` 是绒毛，0 就是皮革。 */
export const fabric = defineModel(
  'fabric',
  {
    ...SURFACE_DEFAULTS,
    ...DETAIL_DEFAULTS,
    ...GRIME_DEFAULTS,
    baseColor: hex('#5A5248'),
    roughness: 0.8,
    fadedColor: hex('#8A8070'),
    fadedRoughness: 0.75,
    fadedAmount: 0,
    stainColor: hex('#2A221A'),
    stainAmount: 0,
    fuzz: 0,
  },
  { ...SCULPTED_TEXTURES, ...DETAIL_TEXTURE },
);

/** 人的皮肤，带胡茬。 */
export const skin = defineModel(
  'skin',
  {
    ...SURFACE_DEFAULTS,
    ...GRIME_DEFAULTS,
    baseColor: hex('#C08A70'),
    roughness: 0.45,
    deepColor: hex('#7A3A2C'),
    deepAmount: 0,
    flushColor: hex('#B4533F'),
    flushAmount: 0,
    stubbleColor: hex('#3A3634'),
    stubbleAmount: 0,
    stubbleGrain: 0.1,
    stubbleTile: 0.25,
    translucency: 0.3,
  },
  SCULPTED_TEXTURES,
);
