import type { ContentLibrary } from '../src/engine/content/contentLibrary.ts';
import { World } from '../src/engine/ecs/world.ts';
import { SCENE_COMPONENTS } from '../src/engine/scene/components.ts';
import { EntityFactory } from '../src/engine/scene/entityFactory.ts';
import { sceneConfig } from '../src/engine/scene/sceneConfig.ts';
import { transformSystem } from '../src/engine/scene/transformSystem.ts';
import { Weather, weatherCycleSchema } from '../src/engine/weather/weather.ts';
import { Creature, SlotRail, Vault } from '../src/plugins/creatures/index.ts';
import { SCENERY_COMPONENTS } from '../tools/lib/sceneComponents.ts';
import { LEVELS } from './calmLevels.ts';

/** 不开画面，把一个场景的实体全摆好，世界矩阵算好。 */
export function spawnScene(content: ContentLibrary, name: string): World {
  const world = new World();
  const factory = new EntityFactory(world, content);
  const added = [Creature, SlotRail, Vault, ...SCENERY_COMPONENTS];
  for (const component of [...SCENE_COMPONENTS, ...added]) factory.registerComponent(component);
  for (const entity of content.load(`scenes/${name}`, sceneConfig).entities) factory.spawn(entity);
  const weather = new Weather(content.load('weather/scald_cycle', weatherCycleSchema));
  transformSystem.update({ world, weather, dt: 0, levels: LEVELS, time: 0, alpha: 1 });
  return world;
}
