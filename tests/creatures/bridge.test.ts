import { beforeEach, describe, expect, it } from 'vitest';
import { SystemScheduler } from '../../src/engine/ecs/systems.ts';
import { World, type Entity } from '../../src/engine/ecs/world.ts';
import { Random } from '../../src/engine/core/random.ts';
import { registerBasicShapes } from '../../src/engine/assets/basicShapes.ts';
import { ModelGenerators } from '../../src/engine/assets/modelGenerators.ts';
import { computeGlobals, createRestPose } from '../../src/engine/animation/pose.ts';
import { FIXED_STEP } from '../../src/engine/core/clock.ts';
import { levelsAt, type Levels } from '../../src/engine/scene/levels.ts';
import {
  Attachment,
  Emitter,
  Model,
  ModelInstance,
  type ModelInstanceData,
  Parent,
  SCENE_COMPONENTS,
  Transform,
  WorldMatrix,
} from '../../src/engine/scene/components.ts';
import { EntityFactory } from '../../src/engine/scene/entityFactory.ts';
import { sceneConfig } from '../../src/engine/scene/sceneConfig.ts';
import { transformSystem } from '../../src/engine/scene/transformSystem.ts';
import { Weather, weatherCycleSchema } from '../../src/engine/weather/weather.ts';
import type { EntityInput, PluginContext } from '../../src/engine/plugin.ts';
import { unrotate, vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { Body } from '../../src/plugins/creatures/bridge/components.ts';
import {
  creatureReports,
  creaturesPlugin,
  hitCreature,
  listCreatures,
  listExhibits,
  showExhibit,
  viewExhibit,
} from '../../src/plugins/creatures/index.ts';
import { WaterDisturber } from '../../src/plugins/water-rain/components.ts';
import { readContent } from '../../tools/lib/content.ts';
import { SCENERY_COMPONENTS } from '../../tools/lib/sceneComponents.ts';
import { LEVELS } from '../calmLevels.ts';

const content = readContent();
const weather = new Weather(content.load('weather/scald_cycle', weatherCycleSchema));

/** 不要显卡的一台引擎：世界、固定步和配置工厂。 */
class Bench {
  readonly world = new World();
  readonly generators = new ModelGenerators();
  levels: Levels = LEVELS;
  private readonly systems = new SystemScheduler();
  private readonly factory = new EntityFactory(this.world, content);
  private time = 0;

  constructor() {
    registerBasicShapes(this.generators);
    for (const component of [...SCENE_COMPONENTS, ...SCENERY_COMPONENTS])
      this.factory.registerComponent(component);
    void creaturesPlugin.setup({
      world: this.world,
      content,
      systems: this.systems,
      random: new Random(1),
      modelGenerators: this.generators,
      registerComponent: (component) => this.factory.registerComponent(component),
      spawn: (config, parent) => this.spawn(config, parent),
      despawn: (entity) => this.factory.despawn(entity),
    } as PluginContext);
  }

  spawn(config: EntityInput, parent?: Entity): Entity {
    return this.factory.spawn({ components: {}, children: [], ...config }, parent);
  }

  run(seconds: number, from = this.time): void {
    this.time = from;
    for (let i = 0; i < Math.round(seconds / FIXED_STEP); i++) {
      this.time += FIXED_STEP;
      this.loadModels();
      const context = {
        world: this.world,
        weather,
        dt: FIXED_STEP,
        levels: this.levels,
        time: this.time,
        alpha: 1,
      };
      this.systems.run('fixed', context);
      this.systems.run('procedural', context);
    }
  }

  /** 生成器做的模型当场就好；姿势每帧从静止姿势开始。 */
  private loadModels(): void {
    for (const [entity, { generator, params }] of [...this.world.query(Model)]) {
      const asset = this.world.get(entity, ModelInstance)?.asset ?? this.generators.build(generator!, params);
      this.world.set(entity, ModelInstance, {
        asset,
        pose: createRestPose(asset),
        globals: new Float32Array(asset.nodes.length * 16),
      } as ModelInstanceData);
    }
  }

  /** 顶面在 0 的一块平台，上面一只怪。 */
  stage(name: string, creature: Record<string, unknown> = {}, size = [60, 1, 60]): Entity {
    this.spawn({ components: { Transform: { position: [0, -0.5, 0] }, Walkable: { size } } });
    const entity = this.spawn({ prefab: `prefabs/creatures/${name}`, components: { Creature: creature } });
    this.refresh();
    return entity;
  }

  refresh(): void {
    for (const [, { asset, pose, globals }] of this.world.query(ModelInstance)) {
      computeGlobals(asset, pose, globals);
    }
    transformSystem.update({ world: this.world, weather, dt: 0, levels: this.levels, time: 0, alpha: 1 });
  }
}

let bench: Bench;
beforeEach(() => {
  bench = new Bench();
});

describe('接进引擎', () => {
  it('怪看见猎手会走过去，位置写回 Transform', () => {
    const crab = bench.stage('kettle_crab');
    bench.spawn({ components: { Transform: { position: [0, 0, 9] }, Hunter: { control: 'still' } } });
    bench.run(8, 20);
    const { position } = bench.world.require(crab, Transform);
    expect(position[2]).toBeGreaterThan(1.5);
    expect(position[1]).toBeCloseTo(0, 1);
  });

  it('没有水、地势更低的场景里，走下台子就站到最低的地面上', () => {
    const lowestGround = -1;
    bench.levels = levelsAt({ lowestGround }, weather.state);
    const crab = bench.stage('kettle_crab', {}, [3, 1, 3]);
    bench.spawn({
      components: { Transform: { position: [0, lowestGround, 9] }, Hunter: { control: 'still' } },
    });
    bench.run(12, 20);
    const { position } = bench.world.require(crab, Transform);
    expect(position[2]).toBeGreaterThan(3);
    expect(position[1]).toBeCloseTo(lowestGround, 1);
  });

  it('打一下，部位和状态都有反应，事件能取到', () => {
    const boiler = bench.stage('old_boiler');
    bench.run(1, 20);
    const { creature } = bench.world.require(boiler, Body);
    const valve = creature.pose.worldPosition[creature.pose.skeleton.indexOf('valve_l1')];
    const hit = { position: valve, direction: [-1, 0, 0], damage: 0, impact: 0, kind: 'valve' };
    expect(hitCreature(bench.world, boiler, hit).part).toBe('valve_l1');
    bench.run(0.1);
    expect(creature.meters.read('valve_l1')).toBeGreaterThan(0.5);
    expect(creatureReports(bench.world, 20).some(({ entity }) => entity === boiler)).toBe(true);
  });

  it('销毁实体，模拟里也没了，特效子实体跟着走', () => {
    const crab = bench.stage('kettle_crab');
    bench.run(0.1, 20);
    expect(listCreatures(bench.world)).toEqual([crab]);
    const emitters = [...bench.world.query(Emitter, Parent)].filter(([, , parent]) => parent === crab);
    expect(emitters.length).toBe(bench.world.require(crab, Body).emitters.size);
  });

  it('模型骨骼跟着模拟走：脚在模型里也踩在同一处', () => {
    const crab = bench.stage('kettle_crab');
    bench.run(1, 20);
    const { rendered } = bench.world.require(crab, Body);
    const { globals } = bench.world.require(crab, ModelInstance);
    bench.refresh();
    const foot = rendered.skeleton.indexOf('leg_l1_foot');
    const inModel = unrotate(
      vec3.sub(rendered.worldPosition[foot], rendered.originPosition),
      rendered.originRotation,
    );
    const drawn = globals.subarray(foot * 16 + 12, foot * 16 + 15);
    inModel.forEach((value, axis) => expect(drawn[axis]).toBeCloseTo(value, 4));
  });

  it.each([
    'eaves_sovereign',
    'false_eaves',
    'false_rivet',
    'kettle_crab',
    'old_boiler',
    'pipe_worm',
    'rain_catcher',
    'roof_lamp',
    'stoker',
  ])('%s 的推水点挂在脚上，跟着骨骼走', (name) => {
    const { entities } = content.load('scenes/creature_arch', sceneConfig);
    for (const entity of entities) if ('Vault' in entity.components) bench.spawn(entity);
    const creature = bench.stage(name);
    bench.run(0.5, 20);
    bench.refresh();
    const { rendered } = bench.world.require(creature, Body);
    const wakes = [...bench.world.query(WaterDisturber, Attachment, WorldMatrix)];
    expect(wakes.length).toBeGreaterThan(0);
    for (const [, , { node }, { current }] of wakes) {
      const foot = rendered.worldPosition[rendered.skeleton.indexOf(node)];
      foot.forEach((value, axis) => expect(current[12 + axis]).toBeCloseTo(value, 2));
    }
  });

  it('不在最外层就说清楚', () => {
    const parent = bench.spawn({});
    bench.spawn({ prefab: 'prefabs/creatures/stoker' }, parent);
    expect(() => bench.run(0.1)).toThrow('要放在场景最外层');
  });
});

describe('场景标出来的位置', () => {
  const enter = (name: string, slot: string, mark: EntityInput['components']): Entity => {
    bench.spawn({ components: { Hunter: { control: 'still' }, Transform: { position: [0.5, 0, 2] } } });
    bench.spawn({ components: mark });
    const size = [60, 1, 60];
    bench.spawn({ components: { Transform: { position: [0, -0.5, 0] }, Walkable: { size } } });
    const definition = `creatures/${name}`;
    const Model = { generator: 'creature_blockout', params: { config: `${definition}/blockout` } };
    const entity = bench.spawn({ components: { Creature: { definition, slot }, Model } });
    bench.refresh();
    bench.run(0.5, 20);
    return entity;
  };

  it('挂檐灯吊在梁底下，头朝天，能沿着梁挪', () => {
    const lamp = enter('roof_lamp', 'lamp_hook', {
      Transform: { position: [0, 3.6, 0], rotation: [0, 90, 0] },
      Slot: { kind: 'lamp_hook', facing: 'down' },
      SlotRail: { travel: 2 },
    });
    const { mover, pose } = bench.world.require(lamp, Body).creature;
    expect(pose.worldPosition[pose.skeleton.indexOf('neck_tip')][1]).toBeCloseTo(3.6, 1);
    expect(pose.worldPosition[pose.skeleton.indexOf('body')][1]).toBeLessThan(3.4);
    expect(Math.abs(mover.rail![2])).toBeCloseTo(1);
  });

  it('背后没地方藏的管口，过路管不用', () => {
    const mark = { Transform: { position: [0, 1, -2], rotation: [90, 0, 0] }, Slot: { kind: 'pipe_mouth' } };
    expect(() => enter('pipe_worm', 'pipe_exit', { ...mark, SlotRail: { travel: 0 } })).toThrow('没有空的');
  });

  it('管口往墙里能钻一整条过路管', () => {
    const pipe = enter('pipe_worm', 'pipe_exit', {
      Transform: { position: [0, 1, -2], rotation: [90, 0, 0] },
      Slot: { kind: 'pipe_mouth' },
    });
    const { mover } = bench.world.require(pipe, Body).creature;
    // 里头那一处离口 3.4 米，朝着口外。
    expect(mover.position[2]).toBeCloseTo(-5.4);
    expect(mover.rail![2]).toBeCloseTo(1);
  });
});

describe('展台', () => {
  const exhibits = listExhibits(content);
  /** 只放和怪物有关的，水和石桥是别的插件的。 */
  const loadStage = (scene = 'creature_stage'): void => {
    const wanted = ['CreatureExhibit', 'Vault', 'Hunter', 'Walkable', 'Slot'];
    for (const entity of content.load(`scenes/${scene}`, sceneConfig).entities) {
      if (wanted.some((name) => name in entity.components)) bench.spawn(entity);
    }
    bench.refresh();
  };

  it('列出做完的九只', () => {
    expect(exhibits.map(({ name }) => name).sort()).toEqual(
      ['伞背沸蟹', '假铆钉', '借檐的', '接雨的', '添煤的', '老汽包', '湿檐旧王', '挂檐灯', '过路管'].sort(),
    );
  });

  // 一个动作一条：旧王二十几个动作连着演，机器忙时会超时
  const acts = exhibits.flatMap(({ id, name, scene, items }) =>
    items.map(({ label, exhibit }) => ({ id, name, scene, label, exhibit })),
  );
  it.each(acts)('$name 能演「$label」', ({ id, scene, exhibit }) => {
    loadStage(scene);
    bench.run(0.1, 20);
    const [before] = listCreatures(bench.world);
    showExhibit(bench.world, exhibit);
    bench.run(1.2);
    const [entity, ...others] = listCreatures(bench.world);
    expect(others).toEqual([]);
    expect(entity).not.toBe(before);
    const { creature } = bench.world.require(entity, Body);
    expect(creature.definition.path).toBe(`creatures/${id}`);
    expect(creature.stateName).toBe(exhibit.show);
  });

  it('旧王吊在桥拱底下，四条后腕都抓着拱，不插进石头', () => {
    loadStage('creature_arch');
    bench.run(3, 20);
    const [entity] = listCreatures(bench.world);
    const { creature } = bench.world.require(entity, Body);
    expect(creature.mover.position[1]).toBeCloseTo(3);
    for (const id of ['arm_l3', 'arm_r3', 'arm_l4', 'arm_r4']) {
      const { points } = creature.appendages.tentacles.get(id)!.strand;
      // 拱从 5 米高开始弯，抓住了梢就在上头
      expect(Math.max(...points.map(([, y]) => y))).toBeGreaterThan(3);
      // 拱面是半宽 8、高 7 的半个椭圆；前面一对绕出拱口搭在拱圈上，出了拱就不算
      const within = points.filter(([, y, z]) => y > 5 && z < 2.1);
      const outward = within.map(([x, y]) => Math.hypot(x / 8, (y - 5) / 7));
      expect(Math.max(...outward)).toBeLessThan(1);
    }
  });

  it('边演边走，走远了回到展台', () => {
    loadStage();
    const { items } = exhibits.find(({ id }) => id === 'kettle_crab')!;
    showExhibit(bench.world, { ...items[0].exhibit, show: 'crab_walk', walk: 2 });
    bench.run(12, 20);
    const [entity] = listCreatures(bench.world);
    const { position } = bench.world.require(entity, Transform);
    expect(Math.hypot(position[0], position[2])).toBeLessThan(10.5);
  });

  it('过路管从管口冒头、喷汽、缩回去连着演，机位守着管口', () => {
    loadStage('creature_haunts');
    const pipe = exhibits.find(({ id }) => id === 'pipe_worm')!;
    const { exhibit } = pipe.items.find(({ label }) => label === '管口喷汽')!;
    showExhibit(bench.world, exhibit);
    const played: string[] = [];
    const heads: number[] = [];
    for (let i = 0; i < 90; i++) {
      bench.run(0.1, 20 + i * 0.1);
      const { creature } = bench.world.require(listCreatures(bench.world)[0], Body);
      const { playing } = creature.player;
      if (playing !== undefined && playing !== played.at(-1)) played.push(playing);
      heads.push(creature.mover.position[2]);
    }
    expect(played.slice(0, 3)).toEqual(['pipe_peek', 'pipe_blast', 'pipe_withdraw']);
    // 从墙里头出来到口上，再回去
    expect(Math.max(...heads) - heads[0]).toBeGreaterThan(2.5);
    expect(viewExhibit(bench.world, pipe).target[2]).toBeCloseTo(exhibit.view.at![2]);
  });

  it('罩人连着位移一起演：跳过去罩住，停一会儿，跳开', () => {
    loadStage('creature_haunts');
    const lamp = exhibits.find(({ id }) => id === 'roof_lamp')!;
    showExhibit(bench.world, lamp.items.find(({ label }) => label === '罩人')!.exhibit);
    const heights: number[] = [];
    for (let i = 0; i < 70; i++) {
      bench.run(0.1, 20 + i * 0.1);
      heights.push(bench.world.require(listCreatures(bench.world)[0], Body).creature.mover.position[1]);
    }
    // 人高 1.8 米，骑在头上一两秒，最后回到地上
    expect(heights.filter((y) => y > 1.4).length).toBeGreaterThan(12);
    expect(heights.at(-1)).toBeCloseTo(0, 1);
  });

  it('钻进管子的，歇下来就回到口上重来', () => {
    loadStage('creature_haunts');
    const { items } = exhibits.find(({ id }) => id === 'pipe_worm')!;
    showExhibit(bench.world, items.find(({ label }) => label === '钻进管口')!.exhibit);
    bench.run(0.2, 20);
    const [first] = listCreatures(bench.world);
    bench.run(4);
    expect(listCreatures(bench.world)).toHaveLength(1);
    expect(listCreatures(bench.world)[0]).not.toBe(first);
  });

  it('机位正对展台', () => {
    loadStage();
    const camera = viewExhibit(bench.world, exhibits[0], { yaw: 0, pitch: 0 });
    const { height, distance } = exhibits[0].view;
    expect(camera.target).toEqual([0, height, 0]);
    expect(camera.position[2]).toBeCloseTo(distance);
  });
});
