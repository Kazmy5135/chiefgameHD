import { describe, expect, it } from 'vitest';
import { type Vec3, vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { StepCheck } from '../../tools/creatures/stepCheck.ts';
import { Stage } from '../../tools/creatures/stage.ts';

const FLAT = {
  project: ([x, , z]: Readonly<Vec3>) => ({ position: [x, 0, z] as Vec3, normal: [0, 1, 0] as Vec3 }),
};

describe('柱子和墙板', () => {
  it.each(['rain_catcher', 'false_eaves'])('%s 站在柱子边上，伸出去的部位不插进去', (name) => {
    const stage = new Stage({ hunter: [0, 0, 5], still: true, weather: 20 });
    const { definition, pose, mover } = stage.spawn(name);
    stage.run(0.2);
    const [{ bone }] = definition.config.feelers;
    const [x, , z] = pose.worldPosition[pose.skeleton.indexOf(bone)];
    const post = { min: [x - 0.15, 0, z - 0.15], max: [x + 0.15, 6, z + 0.15] };
    const before = [...mover.position];
    const check = new StepCheck(FLAT, [post]);
    const perceive = stage.world;
    stage.simulation.step({ ...perceive, solids: [post] }, 1 / 60);
    for (let i = 0; i < 60; i++) stage.simulation.step({ ...perceive, solids: [post] }, 1 / 60);
    check.observe([...stage.simulation.creatures.values()][0], 1);
    expect(check.blocked.get(bone)?.amount ?? 0).toBeLessThan(0.03);
    expect(vec3.distance(mover.position, before)).toBeLessThan(1);
  });
});

describe('蹲低的时候', () => {
  it('添煤的醒来，手不从身前扫过去', () => {
    const stage = new Stage({ hunter: [0, 0, 5], still: true, weather: 20 });
    const stoker = stage.spawn('stoker', { showcase: { show: 'stoker_wake', rest: 1, from: 'sleep' } });
    const hands = ['arm_l_foot', 'arm_r_foot'].map((bone) => stoker.pose.skeleton.indexOf(bone));
    stage.run(0.5);
    let fastest = 0;
    stage.run(3, () => {
      for (const hand of hands) {
        const moved = vec3.distance(stoker.pose.worldPosition[hand], stoker.previousPose.worldPosition[hand]);
        fastest = Math.max(fastest, moved);
      }
    });
    // 手猛地一抓大约每步 0.2 米；扫半圈是 1 米多
    expect(fastest).toBeLessThan(0.25);
  });
});
