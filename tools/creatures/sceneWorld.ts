import { computeGlobals, createRestPose } from '../../src/engine/animation/pose.ts';
import { registerBasicShapes } from '../../src/engine/assets/basicShapes.ts';
import { ModelGenerators } from '../../src/engine/assets/modelGenerators.ts';
import { FIXED_STEP } from '../../src/engine/core/clock.ts';
import { Random } from '../../src/engine/core/random.ts';
import { type SystemContext, SystemScheduler } from '../../src/engine/ecs/systems.ts';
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
import { levelsAt, type LevelsConfig } from '../../src/engine/scene/levels.ts';
import { type EntityConfig, sceneConfig } from '../../src/engine/scene/sceneConfig.ts';
import { transformSystem } from '../../src/engine/scene/transformSystem.ts';
import { Weather, weatherCycleSchema } from '../../src/engine/weather/weather.ts';
import { Hunter } from '../../src/plugins/creatures/bridge/components.ts';
import { ScenePerception } from '../../src/plugins/creatures/bridge/scenePerception.ts';
import { creaturesPlugin } from '../../src/plugins/creatures/index.ts';
import type { Vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { readContent } from '../lib/content.ts';
import { SCENERY_COMPONENTS } from '../lib/sceneComponents.ts';

const IS_CREATURE = /^prefabs\/creatures\//;

export const isCreature = ({ prefab = '' }: EntityConfig): boolean => IS_CREATURE.test(prefab);

/** 不用显卡，把一个场景的地面、墙、棚装起来，怪和人在里面走。 */
export class SceneWorld {
  readonly world = new World();
  /** 从天气一轮里的第几秒开始。 */
  time: number;
  private readonly systems = new SystemScheduler();
  private readonly generators = new ModelGenerators();
  private readonly weather: Weather;
  private readonly levels: LevelsConfig;
  private readonly factory: EntityFactory;

  /** choose 从场景的实体里挑要放的，可以顺手改。 */
  constructor(scene: string, time: number, choose: (entities: EntityConfig[]) => EntityConfig[]) {
    this.time = time;
    const content = readContent();
    this.weather = new Weather(content.load('weather/scald_cycle', weatherCycleSchema));
    this.factory = new EntityFactory(this.world, content);
    const { factory } = this;
    registerBasicShapes(this.generators);
    for (const component of [...SCENE_COMPONENTS, ...SCENERY_COMPONENTS])
      factory.registerComponent(component);
    void creaturesPlugin.setup({
      world: this.world,
      content,
      systems: this.systems,
      random: new Random(1),
      modelGenerators: this.generators,
      registerComponent: (component) => factory.registerComponent(component),
      spawn: (config, parent) => factory.spawn({ components: {}, children: [], ...config }, parent),
      despawn: (entity) => factory.despawn(entity),
    } as PluginContext);
    const { entities, levels } = content.load(`scenes/${scene}`, sceneConfig);
    this.levels = levels;
    for (const entity of choose(entities)) factory.spawn(entity);
    this.settle();
  }

  /** 放一个人，返回他的位置，直接改它就是走动。 */
  addHunter(position: Readonly<Vec3>): Float32Array {
    const components = { Transform: { position }, Hunter: { control: 'player' } };
    const entity = this.factory.spawn({ components, children: [] });
    this.settle();
    return this.world.require(entity, Transform).position;
  }

  get hunter(): { health: number; isEvading: boolean } | undefined {
    return [...this.world.query(Hunter)][0]?.[1];
  }

  perceive(): ScenePerception {
    return new ScenePerception(this.world, this.context().levels);
  }

  /** 走一个固定步。 */
  step(): void {
    this.time += FIXED_STEP;
    this.settle();
    this.systems.run('fixed', { ...this.context(), dt: FIXED_STEP });
  }

  context(): SystemContext {
    const { world, weather, time } = this;
    return { world, weather, levels: levelsAt(this.levels, weather.state), dt: 0, time, alpha: 1 };
  }

  private settle(): void {
    this.loadModels();
    transformSystem.update(this.context());
  }

  /** 生成器做的模型当场做好；GLB 只是看的，不读。 */
  private loadModels(): void {
    for (const [entity, { generator, params }] of [...this.world.query(Model)]) {
      if (!generator || this.world.get(entity, ModelInstance)) continue;
      const asset = this.generators.build(generator, params);
      const pose = createRestPose(asset);
      const globals = new Float32Array(asset.nodes.length * 16);
      computeGlobals(asset, pose, globals);
      this.world.set(entity, ModelInstance, { asset, pose, globals } as ModelInstanceData);
    }
  }
}
