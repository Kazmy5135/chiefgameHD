import type { Plugin } from '#engine';
import { BoilSpot, Rain, Seep, SunGleam, WaterBody, WaterDisturber } from './components.ts';
import { WATER_RAIN_QUALITY } from './quality.ts';
import { SplashSystem } from './water/splashSystem.ts';
import { createWaterRainFeature } from './waterRainFeature.ts';

/** 水面、雨、挡雨深度图、表面湿润。 */
export const waterRainPlugin: Plugin = {
  name: 'water-rain',
  setup: (context) => {
    for (const component of [WaterBody, Rain, BoilSpot, WaterDisturber, SunGleam, Seep])
      context.registerComponent(component);
    context.setShaderHook('SURFACE_WEATHER', 'plugins/water-rain/shaders/surface_weather.wgsl');
    context.systems.add(new SplashSystem(context));
    context.addFeature(
      createWaterRainFeature({
        device: context.device,
        world: context.world,
        content: context.content,
        random: context.random.fork(),
        quality: WATER_RAIN_QUALITY[context.tier],
      }),
    );
  },
};
