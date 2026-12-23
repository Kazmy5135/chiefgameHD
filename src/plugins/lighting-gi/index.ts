import type { Plugin } from '#engine';
import { EngineSource } from './engineSource.ts';
import { GlobalIllumination } from './globalIllumination.ts';
import { LIGHTING_GI_QUALITY } from './quality.ts';
import { geometryReady } from './trace/modelGeometry.ts';

/** 全局光照、环境遮蔽、反射。 */
export const lightingGiPlugin: Plugin = {
  name: 'lighting-gi',
  async setup({ device, tier, world, addFeature }) {
    await geometryReady;
    addFeature(new GlobalIllumination(device, LIGHTING_GI_QUALITY[tier], new EngineSource(world)));
  },
};
