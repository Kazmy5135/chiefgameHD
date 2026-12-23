import { describe, expect, it } from 'vitest';
import { FIXED_STEP } from '#engine';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { quat, type Quat, type Vec3, vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { HOME, SCENES } from '../../tools/creatures/scenes.ts';
import { Stage } from '../../tools/creatures/stage.ts';
import { StepCheck } from '../../tools/creatures/stepCheck.ts';

const WALKERS = [
  'kettle_crab',
  'false_rivet',
  'stoker',
  'false_eaves',
  'rain_catcher',
  'old_boiler',
  'roof_lamp',
  'pipe_worm',
];
const CREATURES = [...new Set([...WALKERS, ...Object.keys(HOME)])];
/** 设计稿：滑步不超过 2 厘米。 */
const SLIDE_LIMIT = 0.02;
/** 任何骨头一步之内转的角度，度。相当于每秒 40 多圈，再快就是跳帧。 */
const JUMP_LIMIT = 45;
/** 触腕看的是每一节在世界里的朝向：一步最多转这么多度。砸桩那一下最快，约 34。 */
const WHIP_LIMIT = 35;

/** 骨头低于地面这么多米算插进去了；砸下来、换姿势时一闪而过的不管，连着这么多秒才算。 */
const BURIED = 0.2;
const BURIED_TIME = 0.35;
/** 本来就在地里的：钉进去的钻头、只用来定位的骨头、趴下时压在身下的炉门。 */
const UNDERGROUND: Readonly<Record<string, RegExp>> = {
  false_rivet: /^drill/,
  false_eaves: /^cage$/,
  stoker: /^latch$/,
  old_boiler: /^drum$/,
};

interface Worst {
  slide: number;
  at: number;
  jump: number;
  bone: string;
  whip: number;
  /** 哪根骨头连着在地里待了多少秒。 */
  buried: number;
  digger: string;
}

/** 演完一个动作，记下踩地的脚偏离落点最多多少、骨头一步最多转多少。 */
function measure(creature: Creature, stage: Stage, seconds: number, underground?: RegExp): Worst {
  const worst: Worst = { slide: 0, at: 0, jump: 0, bone: '', whip: 0, buried: 0, digger: '' };
  const inGround = new Map<string, number>();
  // 出场第一眼是猛地看过去的，不算。
  stage.run(0.1);
  const flexible = new Set(creature.appendages.strands.flatMap(({ bones }) => bones));
  let before = directions(creature);
  stage.run(seconds, () => {
    const now = directions(creature);
    now.forEach((direction, i) => {
      if (now.length !== before.length) return;
      const turn = Math.acos(Math.min(1, vec3.dot(direction, before[i])));
      worst.whip = Math.max(worst.whip, (turn * 180) / Math.PI);
    });
    before = now;
    const check = new StepCheck(stage.world.ground);
    check.observe(creature, stage.time);
    for (const bone of inGround.keys()) if (!isBuried(check, bone)) inGround.delete(bone);
    for (const bone of check.sunk.keys()) {
      if (!isBuried(check, bone) || underground?.test(bone)) continue;
      const seconds = (inGround.get(bone) ?? 0) + FIXED_STEP;
      inGround.set(bone, seconds);
      if (seconds > worst.buried)
        [worst.buried, worst.digger] = [seconds, `${bone}@${stage.time.toFixed(2)}`];
    }
    if (creature.legError > worst.slide) {
      worst.slide = creature.legError;
      worst.at = stage.time;
    }
    creature.pose.rotation.forEach((rotation, bone) => {
      const jump = angleBetween(rotation, creature.previousPose.rotation[bone]);
      if (jump <= worst.jump || flexible.has(bone)) return;
      worst.jump = jump;
      worst.bone = `${creature.pose.skeleton.names[bone]}@${stage.time.toFixed(2)}`;
    });
  });
  return worst;
}

function isBuried({ sunk }: StepCheck, bone: string): boolean {
  return (sunk.get(bone)?.amount ?? 0) > BURIED;
}

/** 每条触腕每一节的朝向；断掉的腕节数会变，按还连着的算。 */
function directions({ appendages }: Creature): Vec3[] {
  return [...appendages.tentacles.values()]
    .filter(({ id }) => !appendages.severed.has(id))
    .flatMap(({ strand: { points } }) =>
      points.slice(1).map((point, i) => vec3.normalize(vec3.sub(point, points[i]))),
    );
}

function angleBetween(a: Quat, b: Quat): number {
  return (2 * Math.acos(Math.min(1, Math.abs(quat.dot(a, b)))) * 180) / Math.PI;
}

describe.each(CREATURES)('%s 的每个动作', (name) => {
  const { motions } = new Stage().definition(name);

  it.each([...motions.keys()])('%s 脚不打滑、骨头不跳、不插进地里', (motion) => {
    const { scene = 'open', from } = HOME[name] ?? {};
    const stage = new Stage({ scene: SCENES[scene], hunter: [0, 0, 4], still: true, weather: 20 });
    const creature = stage.spawn(name, { showcase: { show: motion, rest: 1, from } });
    const { duration } = motions.get(motion)!.config;
    const worst = measure(creature, stage, duration * 1.1 + 2.5, UNDERGROUND[name]);
    expect(worst.slide, `第 ${worst.at.toFixed(2)} 秒`).toBeLessThan(SLIDE_LIMIT);
    expect(worst.jump, worst.bone).toBeLessThan(JUMP_LIMIT);
    expect(worst.whip).toBeLessThan(WHIP_LIMIT);
    if (WALKERS.includes(name)) expect(worst.buried, worst.digger).toBeLessThan(BURIED_TIME);
    expect(vec3.length(creature.mover.position)).toBeLessThan(20);
    expect(creature.previousPose.worldPosition.flat().every(Number.isFinite)).toBe(true);
  });
});

describe.each(WALKERS)('%s 走路', (name) => {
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
