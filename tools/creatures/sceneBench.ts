import { computeGlobals, createRestPose } from '../../src/engine/animation/pose.ts';
import { registerBasicShapes } from '../../src/engine/assets/basicShapes.ts';
import { ModelGenerators } from '../../src/engine/assets/modelGenerators.ts';
import { FIXED_STEP } from '../../src/engine/core/clock.ts';
import { Random } from '../../src/engine/core/random.ts';
import { SystemScheduler } from '../../src/engine/ecs/systems.ts';
import { World } from '../../src/engine/ecs/world.ts';
import type { PluginContext } from '../../src/engine/plugin.ts';
import {
  Model,
  ModelInstance,
  type ModelInstanceData,
  SCENE_COMPONENTS,
  Transform,
} from '../../src/engine/scene/components.ts';
import { EntityFactory } from '../../src/engine/scene/entityFactory.ts';
import { type EntityConfig, sceneConfig } from '../../src/engine/scene/sceneConfig.ts';
import { transformSystem } from '../../src/engine/scene/transformSystem.ts';
import { Weather, weatherCycleSchema } from '../../src/engine/weather/weather.ts';
import { ambushSchema } from '../../src/plugins/creatures/behavior/ambush.ts';
import { Body } from '../../src/plugins/creatures/bridge/components.ts';
import { ScenePerception } from '../../src/plugins/creatures/bridge/scenePerception.ts';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { creaturesPlugin } from '../../src/plugins/creatures/index.ts';
import { type Vec3, vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { FogBank } from '../../src/plugins/vfx/emitters/components.ts';
import { BoilSpot, SunGleam, WaterBody, WaterDisturber } from '../../src/plugins/water-rain/components.ts';
import { ExposureZone, PlayerStart } from '../../src/plugins/world/components.ts';
import { readContent } from '../lib/content.ts';

/** 别的插件的组件，场景里写了就得认识，这里用不上。 */
const DECOR = [BoilSpot, ExposureZone, FogBank, PlayerStart, SunGleam, WaterBody, WaterDisturber];
const IS_CREATURE = /^prefabs\/creatures\//;
/** 天气一轮里雨刚停的时刻，秒。 */
const DRY = 30;
const WALK = 3;

/** 不用显卡，把正式场景的地面、墙、棚和其中一只怪装起来跑。别的怪不放。 */
export class SceneBench {
  /** 它要去的地方，和最后一段路的方向。 */
  readonly goal: Vec3;
  readonly heading: Vec3;
  readonly perception: ScenePerception;
  time = 0;
  private readonly world = new World();
  private readonly systems = new SystemScheduler();
  private readonly weather: Weather;
  private readonly hunter: Float32Array;

  constructor(scene: string, name: string, path?: readonly Vec3[]) {
    const content = readContent();
    this.weather = new Weather(content.load('weather/scald_cycle', weatherCycleSchema));
    const factory = new EntityFactory(this.world, content);
    const generators = new ModelGenerators();
    registerBasicShapes(generators);
    for (const component of [...SCENE_COMPONENTS, ...DECOR]) factory.registerComponent(component);
    void creaturesPlugin.setup({
      world: this.world,
      content,
      systems: this.systems,
      random: new Random(1),
      modelGenerators: generators,
      registerComponent: (component) => factory.registerComponent(component),
      spawn: (config, parent) => factory.spawn({ components: {}, children: [], ...config }, parent),
      despawn: (entity) => factory.despawn(entity),
    } as PluginContext);

    const { entities } = content.load(`scenes/${scene}`, sceneConfig);
    const chosen = entities.find((entity) => entity.name === name);
    if (!chosen) throw new Error(`${scene} 里没有 ${name}，有：${creatureNames(entities).join('、')}`);
    const route = path ?? routeOf(chosen);
    if (path) chosen.components.Creature = { ...chosen.components.Creature, ambush: { path } };
    for (const entity of entities) {
      if (entity === chosen || !IS_CREATURE.test(entity.prefab ?? '')) factory.spawn(entity);
    }
    this.goal = route[route.length - 1];
    this.heading = headingOf(route);
    const start = vec3.addScaled(this.goal, this.heading, 24);
    const hunter = factory.spawn({
      components: { Transform: { position: start }, Hunter: { control: 'player' } },
      children: [],
    });
    this.hunter = this.world.require(hunter, Transform).position;
    this.loadModels(generators);
    this.settle();
    this.perception = new ScenePerception(this.world);
  }

  get creature(): Creature | undefined {
    return [...this.world.query(Body)][0]?.[1].creature;
  }

  /** 走一个固定步；人从远处走到怪要去的地方跟前 near 米，站着不动。 */
  step(near: number): void {
    this.time += FIXED_STEP;
    const from: Vec3 = [...this.hunter];
    const way = vec3.sub(vec3.addScaled(this.goal, this.heading, near), from);
    way[1] = 0;
    const [x, , z] = vec3.addScaled(
      from,
      way,
      Math.min(1, (WALK * FIXED_STEP) / Math.max(vec3.length(way), 1e-6)),
    );
    this.hunter.set(this.perception.ground.project([x, 1, z]).position);
    this.settle();
    this.systems.run('fixed', { ...this.context(), dt: FIXED_STEP });
  }

  private context(): { world: World; weather: Weather; dt: number; time: number; alpha: number } {
    return { world: this.world, weather: this.weather, dt: 0, time: DRY + this.time, alpha: 1 };
  }

  private settle(): void {
    transformSystem.update(this.context());
  }

  /** 生成器做的模型当场做好；GLB 只是看的，不读。 */
  private loadModels(generators: ModelGenerators): void {
    for (const [entity, { generator, params }] of [...this.world.query(Model)]) {
      if (!generator) continue;
      const asset = generators.build(generator, params);
      const pose = createRestPose(asset);
      const globals = new Float32Array(asset.nodes.length * 16);
      computeGlobals(asset, pose, globals);
      this.world.set(entity, ModelInstance, { asset, pose, globals } as ModelInstanceData);
    }
  }
}

function creatureNames(entities: readonly EntityConfig[]): string[] {
  return entities.filter(({ prefab }) => IS_CREATURE.test(prefab ?? '')).map(({ name }) => name ?? '没名字');
}

/** 从藏的地方到要去的地方；没有埋伏的就待在原地。 */
function routeOf({ components }: EntityConfig): readonly Vec3[] {
  const { position = [0, 0, 0] } = components.Transform as { position?: Vec3 };
  const { ambush } = (components.Creature ?? {}) as { ambush?: unknown };
  return [position, ...(ambush ? ambushSchema.parse(ambush).path : [])];
}

/** 最后一段路朝哪；原地不动的朝 +Z。 */
function headingOf(route: readonly Vec3[]): Vec3 {
  if (route.length < 2) return [0, 0, 1];
  const [from, to] = route.slice(-2);
  return vec3.normalize([to[0] - from[0], 0, to[2] - from[2]]);
}
