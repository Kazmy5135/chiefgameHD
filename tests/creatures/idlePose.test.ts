import { describe, expect, it } from 'vitest';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import type { Vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { SCENES } from '../../tools/creatures/scenes.ts';
import { Stage } from '../../tools/creatures/stage.ts';

const bone = ({ pose }: Creature, name: string): Vec3 => pose.worldPosition[pose.skeleton.indexOf(name)];

describe('旧王吊着待机', () => {
  const stage = new Stage({ scene: SCENES.arch, hunter: [0.6, 0, 5], still: true });
  const king = stage.spawn('eaves_sovereign', { showcase: { show: 'king_idle', rest: 1, from: 'hang' } });
  const points = (id: string): readonly Vec3[] => king.appendages.tentacles.get(id)!.strand.points;
  stage.run(2);

  it('身子一直在拱正中，支撑腕左右抓得对称，前面一对搭在拱口的拱圈上', () => {
    stage.run(3, () => expect(Math.abs(bone(king, 'body')[0])).toBeLessThan(0.25));
    for (const pair of ['3', '4']) {
      const [left, right] = ['l', 'r'].map(
        (side) => king.appendages.tentacles.get(`arm_${side}${pair}`)!.hand.hold!,
      );
      expect(left.position[0]).toBeCloseTo(-right.position[0]);
      expect(left.position[1]).toBeCloseTo(right.position[1]);
      expect(left.kind).toBe(pair === '3' ? 'rim' : 'arch');
    }
  });

  it('前面四条腕垂下来，外侧两条的梢往上卷，中间两条晃起来也不碰', () => {
    let gap = Infinity;
    stage.run(3, () => {
      for (const a of points('arm_l1').slice(4)) {
        for (const b of points('arm_r1').slice(4)) gap = Math.min(gap, Math.hypot(a[0] - b[0], a[2] - b[2]));
      }
    });
    expect(gap).toBeGreaterThan(0.4);
    for (const id of ['arm_l1', 'arm_r1', 'arm_l2', 'arm_r2']) {
      const heights = points(id).map(([, y]) => y);
      expect(Math.min(...heights), id).toBeLessThan(heights[0] - 3);
      if (id.endsWith('2')) expect(heights.at(-1)! - Math.min(...heights), id).toBeGreaterThan(0.3);
    }
  });
});

describe('沸蟹平时的样子', () => {
  const spawn = (show: string, walk?: number): [Stage, Creature] => {
    const stage = new Stage({ scene: SCENES.open, hunter: [0, 0, 7], still: true });
    return [stage, stage.spawn('kettle_crab', { showcase: { show, rest: 0.4, walk } })];
  };

  it('站着时两钳让开脸，一前一后，时不时开合', () => {
    const [stage, crab] = spawn('crab_idle');
    stage.run(1);
    const fingers = ['claw_l.finger', 'claw_r.finger'].map((name) =>
      crab.definition.rig.channels.indexOf(name),
    );
    const widest = [0, 0];
    let staggered = 0;
    stage.run(8, () => {
      const [left, right] = ['l', 'r'].map((side) => bone(crab, `claw_${side}_palm`));
      expect(left[0]).toBeGreaterThan(0.55);
      expect(right[0]).toBeLessThan(-0.55);
      // 把右钳照镜子翻到左边，和左钳差多远。
      const [near, far] = ['l', 'r'].map((side) => bone(crab, `claw_${side}_finger`));
      staggered = Math.max(staggered, Math.hypot(near[0] + far[0], near[1] - far[1], near[2] - far[2]));
      fingers.forEach((channel, i) => (widest[i] = Math.max(widest[i], crab.values[channel])));
    });
    expect(staggered).toBeGreaterThan(0.15);
    for (const angle of widest) expect(angle).toBeGreaterThan(25);
  });

  it('走路每条腿都抬到 25 厘米以上，身子跟着落脚往下沉', () => {
    const [stage, crab] = spawn('crab_walk', 0.8);
    stage.run(2);
    const lifted = new Map<string, number>();
    const heights: number[] = [];
    stage.run(3, () => {
      heights.push(bone(crab, 'body')[1]);
      for (const { id, position } of crab.legs!.gait.feet) {
        lifted.set(id, Math.max(lifted.get(id) ?? 0, position[1]));
      }
    });
    expect(lifted.size).toBe(6);
    for (const [id, height] of lifted) expect(height, id).toBeGreaterThan(0.25);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.05);
  });
});
