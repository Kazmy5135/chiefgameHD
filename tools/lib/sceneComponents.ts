import { FogBank } from '../../src/plugins/vfx/emitters/components.ts';
import { Footing } from '../../src/plugins/vfx/emitters/footing.ts';
import {
  BoilSpot,
  Rain,
  Seep,
  SunGleam,
  WaterBody,
  WaterDisturber,
} from '../../src/plugins/water-rain/components.ts';
import { ExposureZone, PlayerStart } from '../../src/plugins/world/components.ts';

/** 场景里会写到、不归怪物插件管的插件组件。不开画面就展开场景的地方要先登记它们；新加了组件补在这里。 */
export const SCENERY_COMPONENTS = [
  BoilSpot,
  ExposureZone,
  FogBank,
  Footing,
  PlayerStart,
  Rain,
  Seep,
  SunGleam,
  WaterBody,
  WaterDisturber,
];
