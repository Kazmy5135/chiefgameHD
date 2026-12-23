import { describe, expect, it } from 'vitest';
import {
  ContentLibrary,
  Emitter,
  ModelInstance,
  Parent,
  Transform,
  World,
  type Entity,
  type ModelInstanceData,
  type PluginContext,
  type SystemContext,
} from '../../../src/engine/index.ts';
import { Game, GameEventLog, type GameEvent, type GameState } from '../../../src/game/index.ts';
import { EffectLibrary } from '../../../src/plugins/vfx/effects/effectLibrary.ts';
import { createGameplaySystem } from '../../../src/plugins/vfx/gameplay/gameplaySystem.ts';
import { PartMaterials } from '../../../src/plugins/vfx/gameplay/partMaterials.ts';
import { readContentFiles } from '../../../tools/lib/content.ts';

const content = new ContentLibrary(readContentFiles());
const library = new EffectLibrary(content);

interface FakeHunter {
  readonly entity: Entity;
  isScalded: boolean;
}

interface Stage {
  readonly hunter: FakeHunter;
  /** 摆一个有这些节点的模型。 */
  readonly addModel: (nodes: readonly string[]) => void;
  readonly send: (event: GameEvent) => void;
  /** 走这么多秒。 */
  readonly run: (seconds: number) => void;
  /** 这会儿在喷的，名字到强弱。 */
  readonly playing: () => Record<string, number>;
}

/** 一局假的：只有特效要看的那几样，测试里随便改。 */
function stage(): Stage {
  const world = new World();
  const create = (parent?: Entity): Entity => {
    const entity = world.create();
    world.set(entity, Transform, Transform.schema.parse({}));
    if (parent !== undefined) world.set(entity, Parent, parent);
    return entity;
  };
  const hunter = {
    entity: create(),
    position: [0, 0.5, 0],
    facing: 0,
    isScalded: false,
    locomotion: { speed: 0, isWading: false, isGrounded: true },
    hook: { phase: 'idle', tip: [0, 1, 6], target: undefined },
  };
  const events = new GameEventLog();
  world.set(world.create(), Game, { state: { hunter } as unknown as GameState, events });
  const context = {
    world,
    content,
    spawn: ({ components }: { components: Record<string, unknown> }, parent?: Entity) => {
      const entity = create(parent);
      world.set(entity, Emitter, Emitter.schema.parse(components.Emitter));
      return entity;
    },
    despawn: (entity: Entity) => world.destroy(entity),
  } as unknown as PluginContext;
  const system = createGameplaySystem(context, library);
  const run = (seconds: number): void => {
    for (let t = 0; t < seconds; t += 0.1) system.update({ world, dt: 0.1 } as SystemContext);
  };
  const playing = (): Record<string, number> =>
    Object.fromEntries(
      [...world.query(Emitter)]
        .filter(([, { active }]) => active)
        .map(([, { effect, rate }]) => [effect.replace('effects/', ''), rate]),
    );
  run(0.1);
  const addModel = (names: readonly string[]): void => {
    const asset = { nodes: names.map((name) => ({ name })) };
    world.set(create(), ModelInstance, { asset } as unknown as ModelInstanceData);
  };
  return { hunter, addModel, run, playing, send: (event) => events.push(event, 0) };
}

const HIT = {
  type: 'hit',
  weapon: 'hammer',
  target: 1,
  position: [0, 1, 0],
  direction: [0, 0, 1],
  damage: 52,
  isWeakSpot: false,
  isKill: false,
  hitStop: 0,
} as const;

describe('打中的是什么料', () => {
  const materials = new PartMaterials(content);
  const hit = { surface: 'shell', isWeakSpot: false } as const;

  it('铁壳、角质、肉分得开', () => {
    expect(materials.of({ ...hit, creature: 'kettle_crab', part: 'shell' })).toBe('iron');
    expect(materials.of({ ...hit, creature: 'kettle_crab', part: 'leg_r2' })).toBe('horn');
    expect(materials.of({ ...hit, creature: 'kettle_crab', part: 'belly' })).toBe('flesh');
  });

  it('旧王的腕看打在哪一面，神经冠露出来才是肉', () => {
    const arm = { ...hit, creature: 'eaves_sovereign', part: 'arm_l1' };
    expect(materials.of(arm)).toBe('horn');
    expect(materials.of({ ...arm, surface: 'flesh' })).toBe('flesh');
    expect(materials.of({ ...arm, part: 'nerve' })).toBe('horn');
    expect(materials.of({ ...arm, part: 'nerve', isWeakSpot: true })).toBe('flesh');
  });
});

it('打中当帧就喷，喷完把喷口收走', () => {
  const { send, run, playing } = stage();
  send({ ...HIT, creature: 'kettle_crab', part: 'shell', surface: 'shell' });
  run(0.1);
  expect(playing()).toEqual({ hit_iron: 1 });
  run(3);
  expect(playing()).toEqual({});
});

it('淋得越久汽越浓，躲进屋檐慢慢散', () => {
  const { hunter, run, playing } = stage();
  hunter.isScalded = true;
  run(2);
  const early = playing().soak_steam;
  run(8);
  expect(playing().soak_steam).toBeGreaterThan(early);
  hunter.isScalded = false;
  run(3);
  expect(playing().soak_steam).toBeGreaterThan(0);
  run(10);
  expect(playing()).toEqual({});
});

it('带滴水点的肉一直滴，没有滴水点的不管', () => {
  const { addModel, run, playing } = stage();
  addModel(['root', 'ring']);
  run(0.1);
  expect(playing()).toEqual({});
  addModel(['root', 'socket_drip_front']);
  run(0.1);
  expect(playing()).toEqual({ carried_drip: 1 });
});

it('玩法会放的特效都有，放一次的都有尽头', () => {
  const bursts = ['iron', 'horn', 'flesh'].flatMap((name) => [`hit_${name}`, `hit_${name}_heavy`]);
  const others = ['hit_wood', 'hit_stone', 'hammer_slam', 'hammer_tap', 'chain_shake', 'step_splash'];
  for (const name of [...bursts, ...others, 'roll_splash', 'plunge', 'limb_cut'])
    expect(library.playTime(`effects/${name}`), name).toBeLessThan(15);
});
