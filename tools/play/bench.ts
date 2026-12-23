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
  Name,
  SCENE_COMPONENTS,
  Transform,
} from '../../src/engine/scene/components.ts';
import { EntityFactory } from '../../src/engine/scene/entityFactory.ts';
import { type Levels, levelsAt, type LevelsConfig } from '../../src/engine/scene/levels.ts';
import { sceneConfig } from '../../src/engine/scene/sceneConfig.ts';
import { transformSystem } from '../../src/engine/scene/transformSystem.ts';
import { Weather, weatherCycleSchema } from '../../src/engine/weather/weather.ts';
import type { GameEvent, GameState } from '../../src/game/index.ts';
import { type Controls, PlayPlugin, type PlaySession, ShoulderCamera } from '../../src/play/index.ts';
import { Creature, creaturesPlugin } from '../../src/plugins/creatures/index.ts';
import { hunterPlugin } from '../../src/plugins/hunter/index.ts';
import { readContent } from '../lib/content.ts';
import { SCENERY_COMPONENTS } from '../lib/sceneComponents.ts';

const IS_CREATURE = /^prefabs\/creatures\//;

export interface BenchOptions {
  readonly level?: string;
  /** 留下哪些怪，按这一局的怪里的名字；不写全留。 */
  readonly creatures?: (name: string) => boolean;
  readonly seed?: number;
}

/** 不用显卡，把整关装起来玩：地面、墙、怪、天气、玩法都是真的，只是不画。 */
export class PlayBench {
  readonly world = new World();
  readonly session: PlaySession;
  readonly weather: Weather;
  /** 从开头到现在的全部事件。 */
  readonly log: GameEvent[] = [];
  time = 0;
  private readonly systems = new SystemScheduler();
  private readonly levelsConfig: LevelsConfig;
  private readonly factory: EntityFactory;
  private readonly generators = new ModelGenerators();
  private readonly scene: ReturnType<typeof sceneConfig.parse>;
  private readonly isWanted: (name: string) => boolean;
  private camera!: ShoulderCamera;
  private seen = 0;

  constructor({ level = 'play/scald_eaves', creatures = () => true, seed = 1 }: BenchOptions = {}) {
    const content = readContent();
    this.factory = new EntityFactory(this.world, content);
    registerBasicShapes(this.generators);
    for (const component of [...SCENE_COMPONENTS, ...SCENERY_COMPONENTS])
      this.factory.registerComponent(component);
    const plugin = new PlayPlugin(level);
    const context = {
      world: this.world,
      content,
      systems: this.systems,
      random: new Random(seed),
      modelGenerators: this.generators,
      registerComponent: (component) => this.factory.registerComponent(component),
      spawn: (config, parent) => this.factory.spawn({ components: {}, children: [], ...config }, parent),
      despawn: (entity) => this.factory.despawn(entity),
    } as PluginContext;
    void creaturesPlugin.setup(context);
    void hunterPlugin.setup(context);
    plugin.setup(context);
    this.session = plugin.session;

    this.scene = content.load(this.session.level.scene, sceneConfig);
    this.levelsConfig = this.scene.levels;
    this.weather = new Weather(content.load(this.scene.weather, weatherCycleSchema));
    this.isWanted = creatures;
    this.open();
  }

  get state(): GameState {
    return this.session.state;
  }

  get controls(): Controls {
    return this.session.controls;
  }

  get levels(): Levels {
    return levelsAt(this.levelsConfig, this.weather.state);
  }

  /** 不看开场，人直接站到门外。 */
  start(): void {
    this.session.start(this.weather, this.time);
    this.session.skipEntrance();
  }

  /** 回标题、再来一趟、暂停里重来，都先这样重载场景。 */
  reload(): void {
    this.world.clear();
    this.time = 0;
    this.open();
  }

  /** 走一个固定步，镜头也跟一步。 */
  step(): void {
    this.time += FIXED_STEP;
    this.weather.update(this.time);
    this.loadModels();
    this.systems.run('fixed', { ...this.context(), dt: FIXED_STEP });
    const { position, target } = this.camera.update(this.subject(), FIXED_STEP);
    this.session.camera.position = position;
    this.session.camera.forward = [target[0] - position[0], target[1] - position[1], target[2] - position[2]];
    for (const { event } of this.session.events.after(this.seen)) this.log.push(event);
    this.seen = this.session.events.latest;
  }

  /** 走 seconds 秒；until 成立就提前停，返回成没成立。 */
  run(seconds: number, until: () => boolean = () => false, each: () => void = () => undefined): boolean {
    for (let i = 0; i < seconds / FIXED_STEP; i++) {
      if (until()) return true;
      each();
      this.step();
    }
    return until();
  }

  /** 把人直接放到一处。 */
  teleport(x: number, z: number, facing = 0): void {
    this.session.body.place([x, 0.6, z]);
    this.controls.intent.yaw = facing;
  }

  events<T extends GameEvent['type']>(type: T): Extract<GameEvent, { type: T }>[] {
    return this.log.filter((event): event is Extract<GameEvent, { type: T }> => event.type === type);
  }

  private open(): void {
    for (const entity of this.scene.entities) {
      if (!IS_CREATURE.test(entity.prefab ?? '')) this.factory.spawn(entity);
    }
    transformSystem.update(this.context());
    this.session.begin(this.world, this.weather, this.levels, this.time);
    this.stageCreatures();
    this.camera = new ShoulderCamera(this.session.terrain, this.session.foes);
    this.loadModels();
  }

  /** 走一步让这一局的怪上场，再拿掉不要的。 */
  private stageCreatures(): void {
    this.systems.run('fixed', { ...this.context(), dt: FIXED_STEP });
    for (const [entity, name] of [...this.world.query(Name, Creature)])
      if (!this.isWanted(name)) this.factory.despawn(entity);
  }

  private subject(): Parameters<ShoulderCamera['update']>[0] {
    const { hunter } = this.state;
    const { yaw, pitch } = this.controls.intent;
    const isRunning = hunter.locomotion.gait === 'run';
    return { feet: hunter.position, yaw, pitch, isRunning, isLaden: hunter.carrying !== undefined };
  }

  private context(): SystemContext {
    return {
      world: this.world,
      weather: this.weather,
      levels: this.levels,
      dt: 0,
      time: this.time,
      alpha: 1,
    };
  }

  /** 怪的骨架当场做好；GLB 只是看的，不读。 */
  private loadModels(): void {
    for (const [entity, { generator, params }] of [...this.world.query(Model)]) {
      if (!generator || this.world.get(entity, ModelInstance) || !this.world.get(entity, Transform)) continue;
      const asset = this.generators.build(generator, params);
      const pose = createRestPose(asset);
      const globals = new Float32Array(asset.nodes.length * 16);
      computeGlobals(asset, pose, globals);
      this.world.set(entity, ModelInstance, { asset, pose, globals } as ModelInstanceData);
    }
  }
}
