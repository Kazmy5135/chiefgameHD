import { beforeEach, describe, expect, it } from 'vitest';
import { computeGlobals, createRestPose } from '../../src/engine/animation/pose.ts';
import { ModelGenerators } from '../../src/engine/assets/modelGenerators.ts';
import { FIXED_STEP } from '../../src/engine/core/clock.ts';
import { Random } from '../../src/engine/core/random.ts';
import { type SystemContext, SystemScheduler } from '../../src/engine/ecs/systems.ts';
import { type Entity, World } from '../../src/engine/ecs/world.ts';
import type { ModelAsset } from '../../src/engine/assets/model.ts';
import type { PluginContext } from '../../src/engine/plugin.ts';
import {
  Interpolated,
  Model,
  ModelInstance,
  type ModelInstanceData,
  Parent,
  SCENE_COMPONENTS,
  Transform,
  WorldMatrix,
} from '../../src/engine/scene/components.ts';
import { EntityFactory } from '../../src/engine/scene/entityFactory.ts';
import { snapshotSystem, transformSystem } from '../../src/engine/scene/transformSystem.ts';
import { Weather, weatherCycleSchema } from '../../src/engine/weather/weather.ts';
import { Game, GameEventLog, type GameState } from '../../src/game/index.ts';
import { Live } from '../../src/plugins/hunter/bridge/components.ts';
import { hunterPlugin } from '../../src/plugins/hunter/index.ts';
import { readContent } from '../../tools/lib/content.ts';
import { LEVELS } from '../calmLevels.ts';

const content = readContent();
const weather = new Weather(content.load('weather/scald_cycle', weatherCycleSchema));

const EMPTY: ModelAsset = { name: 'empty', nodes: [], skins: [], clips: new Map(), materials: new Map() };

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Hunter = Mutable<GameState['hunter']>;

/** 不要显卡的一局：插件的固定步在前，玩法在后，和真的一样；玩法由测试自己写。 */
class Bench {
  readonly world = new World();
  readonly log = new GameEventLog();
  readonly hunter: Hunter;
  readonly body: Entity;
  time = 0;
  private readonly systems = new SystemScheduler();

  constructor() {
    const generators = new ModelGenerators();
    const factory = new EntityFactory(this.world, content);
    for (const component of SCENE_COMPONENTS) factory.registerComponent(component);
    this.systems.add(snapshotSystem);
    void hunterPlugin.setup({
      world: this.world,
      content,
      systems: this.systems,
      random: new Random(1),
      modelGenerators: generators,
      registerComponent: (component) => factory.registerComponent(component),
    } as PluginContext);
    const ground = { Transform: { position: [0, -0.5, 0] }, Walkable: { size: [60, 1, 60] } };
    factory.spawn({ components: ground, children: [] });
    const child = { prefab: 'prefabs/hunters/barto', components: {}, children: [] };
    const entity = factory.spawn({ components: { Transform: {} }, children: [child] });
    this.world.set(entity, Interpolated, {
      position: new Float32Array(3),
      rotation: new Float32Array([0, 0, 0, 1]),
    });
    this.body = [...this.world.query(Parent)].find(([, parent]) => parent === entity)![0];
    this.hunter = {
      entity,
      position: [0, 0, 0],
      velocity: [0, 0, 0],
      facing: 0,
      aim: { yaw: 0, pitch: 0 },
      locomotion: { gait: 'stand', speed: 0, right: 0, forward: 0, isWading: false, isGrounded: true },
      action: { name: 'none', id: 0, elapsed: 0 },
      hook: { phase: 'idle' },
      fatigue: 0,
    } as unknown as Hunter;
    const state = { hunter: this.hunter, sky: { stage: 'clear' } } as unknown as GameState;
    this.world.set(this.world.create(), Game, { state, events: this.log });
    for (const [part, { generator, params }] of [...this.world.query(Model)]) {
      // 正式模型不载，空壳顶着：这里只看骨架
      const asset = generator ? generators.build(generator, params) : EMPTY;
      const globals = new Float32Array(asset.nodes.length * 16);
      this.world.set(part, ModelInstance, {
        asset,
        pose: createRestPose(asset),
        globals,
      } as unknown as ModelInstanceData);
    }
    // 站立面按世界矩阵查，先算好，第一步才踩得到地
    transformSystem.update({ world: this.world } as SystemContext);
  }

  /** 画一帧，中间走 steps 个固定步。 */
  frame(steps: number, alpha: number, play: (hunter: Hunter) => void = () => {}): void {
    const context = { world: this.world, weather, levels: LEVELS, dt: FIXED_STEP, alpha };
    for (let i = 0; i < steps; i++) {
      this.time += FIXED_STEP;
      this.systems.run('fixed', { ...context, time: this.time });
      play(this.hunter);
      this.world.require(this.hunter.entity, Transform).position.set(this.hunter.position);
    }
    this.systems.run('procedural', { ...context, time: this.time });
    const { asset, pose, globals } = this.world.require(this.body, ModelInstance);
    computeGlobals(asset, pose, globals);
    transformSystem.update({ ...context, time: this.time });
  }

  /** 画出来的某根骨头在世界的哪里。 */
  at(bone: string): number[] {
    const { asset, globals } = this.world.require(this.body, ModelInstance);
    const index = asset.nodes.findIndex(({ name }) => name === bone) * 16;
    const { current } = this.world.require(this.body, WorldMatrix);
    const [x, y, z] = globals.subarray(index + 12, index + 15);
    return [0, 1, 2].map((i) => current[i] * x + current[4 + i] * y + current[8 + i] * z + current[12 + i]);
  }
}

const apart = (a: readonly number[], b: readonly number[]): number =>
  Math.hypot(...a.map((value, i) => value - b[i]));

let bench: Bench;
beforeEach(() => {
  bench = new Bench();
});

describe('接上玩法', () => {
  it('加速走起来，画出来的脚踩住时在世界里不滑，帧和固定步对不齐也一样', () => {
    bench.frame(1, 1);
    let speed = 0;
    const walk = (hunter: Hunter): void => {
      speed = Math.min(3, speed + 0.15);
      hunter.velocity = [0, 0, speed];
      hunter.position = [0, 0, hunter.position[2] + speed * FIXED_STEP];
    };
    let [slid, planted, last, held] = [0, 0, bench.at('leg_l_toe'), 0];
    for (let i = 0; i < 200; i++) {
      // 100 赫兹的屏幕：每五帧走三步
      const [before, now] = [i, i + 1].map((frame) => (frame * 3) / 5);
      bench.frame(Math.floor(now) - Math.floor(before), now % 1, walk);
      const toe = bench.at('leg_l_toe');
      // 脚跟着地、脚掌还没拍平时，脚掌本来就在动；插值用到前后两步，都踩平了才算
      const { swing, pitch } = bench.world.require(bench.body, Live).figure.legs.stride.feet[0];
      held = swing || pitch < -0.5 ? 0 : held + 1;
      if (held > 4) {
        slid = Math.max(slid, apart(toe, last));
        planted++;
      }
      last = toe;
    }
    expect(planted).toBeGreaterThan(40);
    expect(slid).toBeLessThan(0.006);
    expect(last[2]).toBeGreaterThan(4);
  });

  it('姿势照 elapsed 摆：玩法顿住，手里的锤子也停住', () => {
    for (let i = 0; i < 30; i++) bench.frame(1, 1);
    let elapsed = 0;
    const swing = (hunter: Hunter): void => {
      elapsed += FIXED_STEP;
      hunter.action = { name: 'swing_1', id: 1, elapsed };
    };
    const rest = bench.at('hammer_head');
    for (let i = 0; i < 16; i++) bench.frame(1, 1, swing);
    const struck = bench.at('hammer_head');
    expect(struck[2] - rest[2]).toBeGreaterThan(0.3);
    // 没有固定步的几帧，画面一点不动
    bench.frame(0, 1);
    expect(apart(bench.at('hammer_head'), struck)).toBeLessThan(1e-6);
  });

  it('挨打晃一下，淋雨掉血不晃', () => {
    const sway = (kind: string): number => {
      bench = new Bench();
      for (let i = 0; i < 30; i++) bench.frame(1, 1);
      const before = bench.at('head');
      const [position, direction] = [
        [0, 1, 0],
        [0, 0, -1],
      ] as const;
      bench.log.push(
        { type: 'hurt', kind, source: undefined, damage: 20, health: 100, position, direction },
        bench.time,
      );
      for (let i = 0; i < 6; i++) bench.frame(1, 1);
      return apart(bench.at('head'), before);
    };
    expect(sway('sweep')).toBeGreaterThan(0.03);
    expect(sway('scald')).toBeLessThan(0.01);
  });

  it('铁链垂到地上摊着，不悬在空中；站在台沿外就往下掉', () => {
    const lowest = (): number =>
      Math.min(...[9, 14, 18].map((link) => bench.at(`chain_${String(link).padStart(2, '0')}`)[1]));
    for (let i = 0; i < 150; i++) bench.frame(1, 1);
    expect(Math.abs(lowest())).toBeLessThan(0.08);
    for (let i = 0; i < 90; i++) {
      bench.frame(1, 1, (hunter) => {
        hunter.position = [80, 0, 0];
      });
    }
    expect(lowest()).toBeLessThan(-0.6);
  });

  it('掉到台沿外：腿悬着，不去够底下的地', () => {
    bench.frame(1, 1);
    for (let i = 0; i < 40; i++) {
      bench.frame(1, 1, (hunter) => {
        hunter.position = [0, 1.2, 0];
        hunter.locomotion = { ...hunter.locomotion, isGrounded: false };
      });
    }
    expect(bench.at('leg_l_boot')[1]).toBeGreaterThan(1.1);
    expect(bench.at('head')[1]).toBeGreaterThan(2.6);
  });
});
