import { vec3 } from 'wgpu-matrix';
import { describe, expect, it } from 'vitest';
import { World } from '../src/engine/ecs/world.ts';
import { Model, Name, Parent, SCENE_COMPONENTS, WorldMatrix } from '../src/engine/scene/components.ts';
import { EntityFactory } from '../src/engine/scene/entityFactory.ts';
import { camerasConfig, sceneConfig } from '../src/engine/scene/sceneConfig.ts';
import { findGround, isSheltered, isSolid } from '../src/engine/scene/volumes.ts';
import { transformSystem } from '../src/engine/scene/transformSystem.ts';
import { Weather, weatherCycleSchema } from '../src/engine/weather/weather.ts';
import { ScenePerception } from '../src/plugins/creatures/bridge/scenePerception.ts';
import { SlotBoard } from '../src/plugins/creatures/creature/slots.ts';
import { Creature, SlotRail, Vault } from '../src/plugins/creatures/index.ts';
import { PlayerStart } from '../src/plugins/world/components.ts';
import { exposureOffsetAt } from '../src/plugins/world/exposure.ts';
import { readContent } from '../tools/lib/content.ts';
import { SCENERY_COMPONENTS } from '../tools/lib/sceneComponents.ts';
import { LEVELS } from './calmLevels.ts';

const content = readContent();

function spawnScene(name: string): World {
  const world = new World();
  const factory = new EntityFactory(world, content);
  const added = [Creature, SlotRail, Vault, ...SCENERY_COMPONENTS];
  for (const component of [...SCENE_COMPONENTS, ...added]) factory.registerComponent(component);
  for (const entity of content.load(`scenes/${name}`, sceneConfig).entities) factory.spawn(entity);
  const weather = new Weather(content.load('weather/scald_cycle', weatherCycleSchema));
  transformSystem.update({ world, weather, dt: 0, levels: LEVELS, time: 0, alpha: 1 });
  return world;
}

/** 名字 → 顶层部件的世界坐标。 */
function placements(world: World): Map<string, number[]> {
  return new Map(
    [...world.query(Name, Model, WorldMatrix)]
      .filter(([entity]) => world.get(entity, Parent) === undefined)
      .map(([, name, , { current }]) => [name, [...current].map((value) => Number(value.toFixed(3)))]),
  );
}

function positionOf(world: World, name: string): number[] {
  const found = [...world.query(Name, WorldMatrix)].filter(([, label]) => label === name);
  expect(found, name).toHaveLength(1);
  return [...vec3.transformMat4([0, 0, 0], found[0][2].current)];
}

/** 沿折线每 0.2 米一个点。 */
function stepsAlong(corners: readonly (readonly [number, number])[]): [number, number][] {
  return corners.slice(1).flatMap(([x, z], i): [number, number][] => {
    const [fromX, fromZ] = corners[i];
    const count = Math.ceil(Math.hypot(x - fromX, z - fromZ) / 0.2);
    return Array.from({ length: count }, (_, step) => {
      const t = (step + 1) / count;
      return [fromX + (x - fromX) * t, fromZ + (z - fromZ) * t];
    });
  });
}

/** 台面 0.5 和水下路 -0.12 差 0.62，要跨得上去。 */
const STEP_HEIGHT = 0.65;

/** 效果图目录里灰模有、正式场景故意不要的示意物和怪物占位。 */
const OMITTED = ['fords', 'placeholder_drum', 'placeholder_sovereign'];

describe('沸雨檐城', () => {
  const world = spawnScene('scald_eaves');

  it('每个部件都和灰模摆在同一处，轮廓才对得上效果图', () => {
    const placed = placements(world);
    for (const [name, matrix] of placements(spawnScene('scald_blockout'))) {
      if (!OMITTED.includes(name)) expect(placed.get(name), name).toEqual(matrix);
    }
  });

  it('从机位离开时曝光不跳：机位的补偿和它所在的曝光区一样', () => {
    for (const [name, shot] of Object.entries(content.load('cameras/scald_eaves', camerasConfig).shots))
      expect(exposureOffsetAt(world, shot.position), name).toBe(shot.exposureOffset);
  });

  it.each([
    // DESIGN 2.5 给的世界坐标
    ['pipe_mouth_low', [10.8, 1.0, -23.3]],
    ['pipe_mouth_high', [11.2, 1.65, -25.2]],
    ['hoop_hook', [15.8, 6.4, -28]],
  ])('%s 在设定给的位置', (name, expected) => {
    positionOf(world, name).forEach((value, axis) =>
      expect(Math.abs(value - expected[axis])).toBeLessThan(0.15),
    );
  });

  it('要占位置的怪，摆的地方都有位置给它，没有的话场景打不开', () => {
    const board = new SlotBoard();
    new ScenePerception(world).offerSlots(world, board);
    for (const [entity, { slot }, name, { current }] of world.query(Creature, Name, WorldMatrix)) {
      if (slot === null) continue;
      // 旧王的位置在拱顶，离摆它的点有几米
      const seat = board.nearest(slot, [current[12], current[13], current[14]], 10, entity);
      expect(seat, name).toBeDefined();
      board.claim(seat!, entity);
    }
  });

  // DESIGN 2.2 的两条主路线和去广场的两条路，拐点是 [x, z]
  it.each<[string, [number, number][]]>([
    [
      '进门到大穹顶',
      [
        [5.6, 23],
        [5.6, 19],
        [3.2, -3],
        [-1.2, -10.6],
        [-2.5, -13],
      ],
    ],
    [
      '穹顶到旧王拱前',
      [
        [-2.5, -13],
        [-1.5, -19],
        [-8, -23],
        [-12.5, -24],
        [-24, -42],
        [-27, -56],
        [-20, -54],
        [-20, -65],
      ],
    ],
    [
      '岔口经腌肉棚到铁釜',
      [
        [3.2, -3],
        [11.2, -5.6],
        [9.3, -28],
        [5, -27],
      ],
    ],
    [
      '铁釜经栈道断头到零号拱',
      [
        [9.3, -28],
        [8.2, -40],
        [3.5, -47.5],
        [0, -57],
        [0, -64],
      ],
    ],
    [
      '进锅炉肚子',
      [
        [9.9, -21],
        [11.6, -20.5],
        [13, -25],
        [15.6, -33.5],
      ],
    ],
    [
      '闸门棚到广场',
      [
        [5.6, 21],
        [18, 16],
        [30, 16],
      ],
    ],
    [
      '腌肉棚后面到广场',
      [
        [14.6, -7],
        [17, -5],
        [19, 4],
        [22, 8],
      ],
    ],
  ])('%s 一路踩得住', (_, corners) => {
    let height = 0.5;
    for (const [x, z] of stepsAlong(corners)) {
      const ground = findGround(world, [x, height, z], STEP_HEIGHT);
      expect(ground, `(${x.toFixed(1)}, ${z.toFixed(1)}) 脚下是空的`).toBeDefined();
      height = ground!.height;
      expect(isSolid(world, [x, height + 1, z]), `(${x.toFixed(1)}, ${z.toFixed(1)}) 被挡住了`).toBe(false);
    }
  });

  it('第一人称从栈道上开始，面朝大穹顶那边', () => {
    const [[, , { current }], ...others] = [...world.query(PlayerStart, WorldMatrix)];
    expect(others).toHaveLength(0);
    expect(findGround(world, [current[12], current[13], current[14]])?.height).toBeCloseTo(0.5);
    expect(current[10]).toBeLessThan(-0.9);
  });

  it('水下路在水面下 0.12，台面高 0.5，深水没有底', () => {
    expect(findGround(world, [-20, 0, -52])?.height).toBeCloseTo(-0.12);
    expect(findGround(world, [30, 0.5, 16])?.height).toBeCloseTo(0.5);
    expect(findGround(world, [-8, 0.5, -16]), '炉筒里面').toBeUndefined();
    expect(findGround(world, [-30, 0.5, 0]), '开阔水面').toBeUndefined();
  });

  it.each<[string, boolean, [number, number]]>([
    ['闸门棚', true, [5.6, 22]],
    ['大穹顶', true, [-2.5, -14]],
    ['倒扣铁釜', true, [3.4, -26]],
    ['老汽包肚子底下', true, [30, 16]],
    ['长栈道', false, [-18, -33]],
    ['岔口', false, [3.2, -3]],
  ])('%s 能不能躲雨和屋檐清单一致', (_, expected, [x, z]) => {
    expect(isSheltered(world, [x, 1.5, z])).toBe(expected);
  });
});
