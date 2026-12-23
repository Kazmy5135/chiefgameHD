import { describe, expect, it } from 'vitest';
import { FIXED_STEP } from '#engine';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { quat, type Quat, vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { Stage } from '../../tools/creatures/stage.ts';

const CREATURES = ['kettle_crab', 'false_rivet', 'stoker', 'false_eaves', 'rain_catcher', 'old_boiler'];
/** 设计稿：滑步不超过 2 厘米。 */
const SLIDE_LIMIT = 0.02;
/** 任何骨头一步之内转的角度，度。相当于每秒 40 多圈，再快就是跳帧。 */
const JUMP_LIMIT = 45;

interface Worst {
  slide: number;
  at: number;
  jump: number;
  bone: string;
}

/** 演完一个动作，记下踩地的脚偏离落点最多多少、骨头一步最多转多少。 */
function measure(creature: Creature, stage: Stage, seconds: number): Worst {
  const worst: Worst = { slide: 0, at: 0, jump: 0, bone: '' };
  stage.run(seconds, () => {
    if (creature.legError > worst.slide) {
      worst.slide = creature.legError;
      worst.at = stage.time;
    }
    creature.pose.rotation.forEach((rotation, bone) => {
      const jump = angleBetween(rotation, creature.previousPose.rotation[bone]);
      if (jump <= worst.jump) return;
      worst.jump = jump;
      worst.bone = `${creature.pose.skeleton.names[bone]}@${stage.time.toFixed(2)}`;
    });
  });
  return worst;
}

function angleBetween(a: Quat, b: Quat): number {
  return (2 * Math.acos(Math.min(1, Math.abs(quat.dot(a, b)))) * 180) / Math.PI;
}

describe.each(CREATURES)('%s 的每个动作', (name) => {
  const { motions } = new Stage().definition(name);

  it.each([...motions.keys()])('%s 脚不打滑、骨头不跳', (motion) => {
    const stage = new Stage({ hunter: [0, 0, 4], still: true, weather: 20 });
    const creature = stage.spawn(name, { showcase: { show: motion, rest: 1 } });
    const { duration } = motions.get(motion)!.config;
    const worst = measure(creature, stage, duration * 1.1 + 2.5);
    expect(worst.slide, `第 ${worst.at.toFixed(2)} 秒`).toBeLessThan(SLIDE_LIMIT);
    expect(worst.jump, worst.bone).toBeLessThan(JUMP_LIMIT);
    expect(vec3.length(creature.mover.position)).toBeLessThan(20);
    expect(creature.previousPose.worldPosition.flat().every(Number.isFinite)).toBe(true);
  });
});

describe.each(CREATURES)('%s 走路', (name) => {
  it('各种速度下脚不打滑，腿的关节不超范围', () => {
    const stage = new Stage({ hunter: [0, 0, 5], weather: 20 });
    const creature = stage.spawn(name);
    const { legs: configs, legTypes } = creature.definition.rig;
    const limits = [...configs.values()].map(({ type }) => [legTypes[type].swivel, ...legTypes[type].hinges]);
    let slide = 0;
    stage.run(30 / 1, () => {
      slide = Math.max(slide, creature.legError);
      creature.legs?.jointAngles().forEach((angles, leg) => {
        angles.forEach((angle, joint) => {
          expect(angle).toBeGreaterThanOrEqual(limits[leg][joint][0] - 1e-6);
          expect(angle).toBeLessThanOrEqual(limits[leg][joint][1] + 1e-6);
        });
      });
    });
    expect(slide).toBeLessThan(SLIDE_LIMIT);
    expect(FIXED_STEP).toBeCloseTo(1 / 60);
  });
});
