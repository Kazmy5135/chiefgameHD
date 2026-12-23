import { describe, expect, it } from 'vitest';
import { FIXED_STEP } from '#engine';
import { nearestOpening } from '../../src/plugins/creatures/behavior/shelters.ts';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { FLAT_GROUND, type Ground } from '../../src/plugins/creatures/creature/ground.ts';
import { findRoute } from '../../src/plugins/creatures/creature/routes.ts';
import { type Box, intoBox } from '../../src/plugins/creatures/creature/surroundings.ts';
import { horizontalDistance, UP, type Vec3 } from '../../src/plugins/creatures/math/vector.ts';
import type { Scene } from '../../tools/creatures/scenes.ts';
import { Stage } from '../../tools/creatures/stage.ts';

/** 横在中间的墙，两头绕得过去。 */
const WALL: Box = { min: [-2, 0, -0.2], max: [2, 3, 0.2] };
const WALKER = { girth: 0.3, ledge: 0.3 };
const FLAT = { ground: FLAT_GROUND, solids: [WALL] };

/** 四面围死的屋子。 */
const ROOM: Box[] = [
  { min: [-2, 0, 1.8], max: [2, 3, 2] },
  { min: [-2, 0, -2], max: [2, 3, -1.8] },
  { min: [1.8, 0, -2], max: [2, 3, 2] },
  { min: [-2, 0, -2], max: [-1.8, 3, 2] },
];

const lengthOf = (route: readonly Readonly<Vec3>[]): number =>
  route.slice(1).reduce((total, point, i) => total + horizontalDistance(route[i], point), 0);

/** 离盒子的水平距离，进去了是 0。 */
function gapTo(box: Box, point: Readonly<Vec3>): number {
  const [x, , z] = intoBox(box, point);
  const outside = (value: number, axis: 0 | 2): number =>
    Math.max(box.min[axis] - value, value - box.max[axis], 0);
  return Math.hypot(outside(x, 0), outside(z, 2));
}

describe('找路', () => {
  const [from, to]: Vec3[] = [
    [0.5, 0, -2],
    [0.5, 0, 2],
  ];

  it('没东西挡着就直着走', () => {
    expect(findRoute(from, to, WALKER, { ground: FLAT_GROUND })).toEqual([to]);
  });

  it('隔着墙从近的一头绕，不擦墙，也不绕远', () => {
    const route = [from, ...findRoute(from, to, WALKER, FLAT)!];
    expect(route.at(-1)).toEqual(to);
    expect(Math.max(...route.map(([x]) => x))).toBeGreaterThan(2.2);
    expect(lengthOf(route)).toBeLessThan(6.2);
    for (const point of route) expect(gapTo(WALL, point)).toBeGreaterThan(0.25);
  });

  it('肯绕的路不够长、四面都围死，就是走不通', () => {
    expect(findRoute(from, to, WALKER, FLAT, 0.5)).toBeUndefined();
    expect(findRoute([0, 0, 0], [0, 0, 5], WALKER, { ground: FLAT_GROUND, solids: ROOM })).toBeUndefined();
  });

  it('缺口绕着走；人在台子上，跳得上去的走得通，跳不上去的不通', () => {
    const pit: Ground = {
      project: ([x, , z]) => ({
        position: [x, Math.abs(z) < 0.5 && x < 1.5 ? -1 : 0, z],
        normal: UP,
      }),
    };
    const route = findRoute([0, 0, -2], [0, 0, 2], WALKER, { ground: pit })!;
    expect(Math.max(...route.map(([x]) => x))).toBeGreaterThan(1.8);
    const step: Ground = { project: ([x, , z]) => ({ position: [x, z > 1 ? 0.9 : 0, z], normal: UP }) };
    expect(findRoute([0, 0, 0], [0, 0.9, 3], WALKER, { ground: step })).toBeDefined();
    const cliff: Ground = {
      project: ([x, y, z]) => ({ position: [x, z > 1 && y > 2 ? 3 : 0, z], normal: UP }),
    };
    expect(findRoute([0, 0, 0], [0, 3, 2], WALKER, { ground: cliff })).toBeUndefined();
  });
});

describe('隔着墙找人', () => {
  const near = (creature: Creature, stage: Stage): number =>
    horizontalDistance(creature.mover.position, stage.hunter!.position);
  const scene = (solids: readonly Box[], out?: Vec3): Scene => ({
    outlines: [],
    solids,
    ...(out && {
      slot: 'pipe_exit',
      slots: [{ kind: 'pipe_exit', pose: { position: [0, 0.8, -4], up: UP, forward: [0, 0, 1], rail: out } }],
    }),
  });

  it.each(['pipe_worm', 'roof_lamp', 'false_rivet'])('%s 绕过墙去打人，不顶着墙跑', (name) => {
    const stage = new Stage({ scene: scene([WALL]), hunter: [0.3, 0, 1.5], still: true });
    const creature = stage.spawn(name, { position: [0, 0, -2], slot: undefined });
    let stuck = 0;
    let closest = Infinity;
    let last = [...creature.mover.position];
    stage.run(12, () => {
      const { mode, position, velocity } = creature.mover;
      const moved = horizontalDistance(position, last) / FIXED_STEP;
      if (mode === 'walk' && Math.hypot(velocity[0], velocity[2]) > 1 && moved < 0.2) stuck += FIXED_STEP;
      last = [...position];
      if (position[2] > 0.2) closest = Math.min(closest, near(creature, stage));
    });
    expect(closest).toBeLessThan(1.5);
    expect(stuck).toBeLessThan(0.5);
  });

  it('过路管在管子里看见人在墙那边，绕远了就不出来；人走到这边才出来', () => {
    const long: Box = { min: [-5, 0, 1.2], max: [5, 3, 1.4] };
    const out: Vec3 = [0, 0, 3];
    const behind = new Stage({ scene: scene([long], out), hunter: [0, 0, 3], still: true });
    const hidden = behind.spawn('pipe_worm');
    behind.run(8);
    expect(hidden.stateName).toBe('nest');
    behind.hunter!.position.splice(0, 3, 1, 0, 0.6);
    let isOut = false;
    behind.run(10, () => (isOut ||= hidden.stateName === 'hunt'));
    expect(isOut).toBe(true);
  });
});

it('拖着人往外走，挑不贴墙的方向', () => {
  const beside: Box = { min: [0.7, 0, -8], max: [1, 3, 8] };
  const heading = { position: [0, 0, 0], yaw: Math.PI / 2 };
  const [x] = nearestOpening({ shelters: [], solids: [beside] }, heading, 4, 0.6)!;
  expect(nearestOpening({ shelters: [] }, heading, 4, 0.6)![0]).toBeCloseTo(4);
  expect(x).toBeLessThan(0.2);
});
