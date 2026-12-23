import type { Plugin } from '#engine';
import { BoilSpot, Seep, SunGleam, WaterBody, WaterDisturber } from './components.ts';
import { rainProfileSchema } from './config/rainProfile.ts';
import { WATER_RAIN_QUALITY } from './quality.ts';
import { createWaterRainFeature } from './waterRainFeature.ts';

/** 这座城只有一种雨。 */
const RAIN_PROFILE = 'rain/black_rain';

/** 水面、雨、挡雨深度图、表面湿润。 */
export const waterRainPlugin: Plugin = {
  name: 'water-rain',
  setup: (context) => {
    for (const component of [WaterBody, BoilSpot, WaterDisturber, SunGleam, Seep])
      context.registerComponent(component);
    context.setShaderHook('SURFACE_WEATHER', 'plugins/water-rain/shaders/surface_weather.wgsl');
    context.addFeature(
      createWaterRainFeature({
        device: context.device,
        world: context.world,
        content: context.content,
        random: context.random.fork(),
        rain: context.content.load(RAIN_PROFILE, rainProfileSchema),
        quality: WATER_RAIN_QUALITY[context.tier],
      }),
    );
  },
};
