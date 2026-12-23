import type { Plugin } from '#engine';
import { EffectLibrary } from './effects/effectLibrary.ts';
import { FogBank, Replay } from './emitters/components.ts';
import { Footing } from './emitters/footing.ts';
import { atmosphereSchema } from './fog/atmosphere.ts';
import { chainGenerator } from './gameplay/chainModel.ts';
import { createGameplaySystem } from './gameplay/gameplaySystem.ts';
import { LensEffect } from './lens/lensEffect.ts';
import { createDyingLightSystem, DyingLight } from './lights/dyingLight.ts';
import { createEffectLightSystem } from './lights/effectLights.ts';
import { VFX_QUALITY } from './quality.ts';
import { loadFlipbooks } from './textures/flipbook.ts';
import { loadFlipbookTextures } from './textures/flipbookTextures.ts';
import { createVfxFeature } from './vfxFeature.ts';

const ATMOSPHERE = 'effects/atmosphere/scald_eaves';

/** 粒子、蒸汽、体积雾和光柱，以及糊在镜头上的东西、光怎么灭。 */
export const vfxPlugin: Plugin = {
  name: 'vfx',
  setup: async (context) => {
    const { device, tier, content, systems, textures, spawn, registerComponent, addFeature } = context;
    registerComponent(Replay);
    registerComponent(FogBank);
    registerComponent(Footing);
    registerComponent(LensEffect);
    registerComponent(DyingLight);
    context.modelGenerators.register('hook_chain', chainGenerator);
    const library = new EffectLibrary(content);
    systems.add(createDyingLightSystem());
    // 先放出玩法要的喷口，它们自带的灯当帧就亮
    systems.add(createGameplaySystem(context, library));
    systems.add(createEffectLightSystem(library, spawn));
    const flipbooks = loadFlipbooks(content);
    addFeature(
      createVfxFeature(device, {
        library,
        flipbooks,
        flipbookTextures: await loadFlipbookTextures(textures, flipbooks),
        atmosphere: content.load(ATMOSPHERE, atmosphereSchema),
        quality: VFX_QUALITY[tier],
      }),
    );
  },
};
