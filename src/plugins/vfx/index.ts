import type { Plugin } from '#engine';
import { EffectLibrary } from './effects/effectLibrary.ts';
import { Emitter, FogBank } from './emitters/components.ts';
import { atmosphereSchema } from './fog/atmosphere.ts';
import { VFX_QUALITY } from './quality.ts';
import { loadFlipbooks } from './textures/flipbook.ts';
import { loadFlipbookTextures } from './textures/flipbookTextures.ts';
import { createVfxFeature } from './vfxFeature.ts';

const ATMOSPHERE = 'effects/atmosphere/scald_eaves';

/** 粒子、蒸汽、体积雾和光柱。 */
export const vfxPlugin: Plugin = {
  name: 'vfx',
  setup: async ({ device, tier, content, registerComponent, addFeature }) => {
    registerComponent(Emitter);
    registerComponent(FogBank);
    const flipbooks = loadFlipbooks(content);
    addFeature(
      createVfxFeature(device, {
        library: new EffectLibrary(content),
        flipbooks,
        flipbookTextures: await loadFlipbookTextures(device, flipbooks),
        atmosphere: content.load(ATMOSPHERE, atmosphereSchema),
        quality: VFX_QUALITY[tier],
      }),
    );
  },
};
