import { describe, expect, it } from 'vitest';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import type { Ground } from '../../src/plugins/creatures/creature/ground.ts';
import { hasRoom, keepOut } from '../../src/plugins/creatures/creature/obstacles.ts';
import type { Box } from '../../src/plugins/creatures/creature/surroundings.ts';
import { horizontalDistance, UP, type Vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { besideLedge, surveySwing, swingPoint } from '../../src/plugins/creatures/modules/swingPath.ts';
import { over, StepCheck } from '../../tools/creatures/stepCheck.ts';
import { Stage, type StageOptions } from '../../tools/creatures/stage.ts';

/** 水底到台面，沸雨檐城里最高的一步。 */
const BED = -0.6;
const DECK = 0.5;
const EDGE = 6;
const deckFrom = (inside: (z: number) => boolean): Ground => ({
  project: ([x, , z]) => ({ position: [x, inside(z) ? DECK : BED, z], normal: UP }),
});
const UPWARD = deckFrom((z) => z >= EDGE);
const DOWNWARD = deckFrom((z) => z < EDGE);
const POST: Box = { min: [-0.3, -1, 5.7], max: [0.3, 4, 6.3] };

/** 惊动以后走到 12 米外，一路盯着。 */
function walk(name: string, options: StageOptions, x = 0): [StepCheck, Creature] {
  const ground = options.ground ?? deckFrom(() => false);
  const stage = new Stage({ still: true, ...options, ground });
  const height = ground.project([0, 0, 0]).position[1];
  const creature = stage.spawn(name, {
    position: [0, height, 0],
    ambush: { path: [[x, height, 12]], rouse: 8 },
  });
  const check = new StepCheck(ground, stage.world.solids);
  stage.run(1);
  creature.notify('rouse');
  stage.run(24, () => check.observe(creature, stage.time));
  return [check, creature];
}

const WALKERS = ['kettle_crab', 'false_eaves', 'rain_catcher', 'stoker'];

describe('上下台沿', () => {
  it.each(WALKERS)('%s 爬上台面，腿不穿台板，踩住的脚不滑', (name) => {
    const [check, creature] = walk(name, { ground: UPWARD });
    expect(creature.mover.position[2]).toBeGreaterThan(EDGE + 2);
    expect(creature.mover.position[1]).toBeCloseTo(DECK, 1);
    expect(over(check.sunk, 0.3)).toEqual([]);
    expect(over(check.slipped, 0.01)).toEqual([]);
  });

  it.each(WALKERS)('%s 从台面下到水底也一样', (name) => {
    const [check, creature] = walk(name, { ground: DOWNWARD });
    expect(creature.mover.position[2]).toBeGreaterThan(EDGE + 2);
    expect(creature.mover.position[1]).toBeCloseTo(BED, 1);
    expect(over(check.sunk, 0.3)).toEqual([]);
    expect(over(check.slipped, 0.01)).toEqual([]);
  });

  it('要上台沿的一步先提够高再送过去', () => {
    const [from, to]: Vec3[] = [
      [0, BED, 5],
      [0, DECK, 7],
    ];
    const crossing = surveySwing(from, to, UPWARD);
    for (let i = 0; i <= 50; i++) {
      const [, y, z] = swingPoint({ from, to, crossing }, 0.3, i / 50);
      if (z > EDGE) expect(y).toBeGreaterThanOrEqual(DECK);
    }
    expect(swingPoint({ from, to, crossing }, 0.3, 1)).toEqual(to);
  });

  it('落点贴着台沿就让开，已经在台上的踩回台上', () => {
    const near: Vec3 = [0, BED, EDGE - 0.1];
    expect(besideLedge(near, [0, BED, 3], UPWARD)[2]).toBeLessThan(-0.2);
    expect(besideLedge(near, [0, DECK, 7], UPWARD)[2]).toBeGreaterThan(0.1);
    expect(besideLedge([0, BED, 2], [0, BED, 1], UPWARD)).toEqual([0, 0, 0]);
  });
});

describe('柱子和墙板', () => {
  it.each(WALKERS)('%s 路上有柱子就贴着滑过去', (name) => {
    const scene = { solids: [POST] } as unknown as StageOptions['scene'];
    const [, creature] = walk(name, { scene }, 0.5);
    expect(horizontalDistance(creature.mover.position, [0.5, 0, 12])).toBeLessThan(4);
  });

  it('身子陷进去的推到外面，不往高处低处挪', () => {
    const position: Vec3 = [0.1, 0, 5.5];
    keepOut(position, 1, [POST]);
    expect(position[1]).toBe(0);
    // 柱子当圆的推：离它中心是半个柱宽加 1 米
    const { min, max } = POST;
    const center = [(min[0] + max[0]) / 2, 0, (min[2] + max[2]) / 2];
    expect(horizontalDistance(position, center)).toBeCloseTo(1 + (max[2] - min[2]) / 2, 3);
  });

  it('头顶上的横梁和脚边的矮坎不挡路', () => {
    const beam: Box = { min: [-5, 3, -1], max: [5, 4, 1] };
    const sill: Box = { min: [-5, 0, -1], max: [5, 0.3, 1] };
    expect(hasRoom([0, 0, 0], 1, [beam, sill])).toBe(true);
    expect(hasRoom([0, 0, 5], 1, [POST])).toBe(false);
  });
});
