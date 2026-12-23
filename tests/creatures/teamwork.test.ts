import { describe, expect, it } from 'vitest';
import { Prey, preySchema } from '../../src/plugins/creatures/behavior/prey.ts';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import type { Target } from '../../src/plugins/creatures/creature/surroundings.ts';
import { type Vec3, vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { SCENES } from '../../tools/creatures/scenes.ts';
import { Stage } from '../../tools/creatures/stage.ts';
import { names, record, runUntil } from './scenario.ts';

const at = ({ pose }: Creature, name: string): Vec3 => [...pose.worldPosition[pose.skeleton.indexOf(name)]];

describe('几个人里盯谁', () => {
  const target = (id: string, z: number): Target => ({
    id,
    position: [0, 0, z],
    velocity: [0, 0, 0],
    radius: 0.35,
    height: 1.7,
  });
  const farthest = preySchema.parse({ pick: 'farthest', within: 8 });

  it('不写就盯最近的', () => {
    const prey = new Prey(preySchema.parse({}));
    expect(prey.choose([target('a', 5), target('b', 3)], [0, 0, 0], false)?.id).toBe('b');
  });

  it('挑够得着的里面最远的；都够不着就盯最近的', () => {
    const near = target('near', 3);
    expect(new Prey(farthest).choose([near, target('far', 7), target('out', 12)], [0, 0, 0], false)?.id).toBe(
      'far',
    );
    expect(new Prey(farthest).choose([target('a', 14), target('b', 11)], [0, 0, 0], false)?.id).toBe('b');
  });

  it('差不多远时不来回换，招式出到一半也不换', () => {
    const prey = new Prey(farthest);
    prey.choose([target('a', 6), target('b', 5)], [0, 0, 0], false);
    expect(prey.choose([target('a', 6), target('b', 6.4)], [0, 0, 0], false)?.id).toBe('a');
    expect(prey.choose([target('a', 3), target('b', 7)], [0, 0, 0], true)?.id).toBe('a');
    expect(prey.choose([target('a', 3), target('b', 7)], [0, 0, 0], false)?.id).toBe('b');
  });

  it('旧王越过跟前的人，横扫打中远处的', () => {
    const stage = new Stage({
      scene: SCENES.arch,
      hunter: [0.5, 0, 4],
      others: [[-3.5, 0, 7.2]],
      still: true,
      weather: 5,
    });
    const king = stage.spawn('eaves_sovereign');
    const struck = new Set<string>();
    const entries = record(stage, 24, (events) => {
      for (const event of events) if (event.type === 'strike') struck.add(event.target);
    });
    expect(king.vitals.fraction).toBe(1);
    expect(names(entries)).toContain('sweep');
    expect(struck).toContain('hunter_2');
  });
});

/** 蟹往旁边的棚子走，棚子在 x 处，管子在另一头，人在蟹停下的地方前面。 */
function rainyPair(seed = 1, x = -3): [Stage, Creature, Creature] {
  const stage = new Stage({
    hunter: [x, 0, 3.6],
    still: true,
    seed,
    weather: 53.5,
    shelters: [{ min: [x - 1.5, 0, -1.5], max: [x + 1.5, 3, 1.5] }],
  });
  const crab = stage.spawn('kettle_crab');
  return [stage, crab, stage.spawn('pipe_worm', { position: [2.2, 0, 2.6], yaw: Math.PI })];
}

describe('过路管盘在沸蟹腿中间', () => {
  it('雨前盘上去，跟着蟹一起挪，身子一直在壳底下', () => {
    const [stage, crab, pipe] = rainyPair(1, -9);
    runUntil(stage, pipe, 'ride', 10);
    expect(pipe.mover.mode).toBe('attached');
    for (const name of ['front_05', 'middle', 'back_05']) {
      const offset = vec3.sub(at(pipe, name), crab.mover.position);
      expect(Math.hypot(offset[0], offset[2]), name).toBeLessThan(1.35);
    }
    const before = [...crab.mover.position];
    stage.run(1);
    expect(vec3.distance(crab.mover.position, before)).toBeGreaterThan(0.3);
    expect(vec3.distance(at(pipe, 'middle'), at(crab, 'body'))).toBeLessThan(1.35);
  });

  it('带着管子的蟹走得慢', () => {
    const [stage, crab, pipe] = rainyPair();
    const passed = names(record(stage, 5)).join();
    expect(passed).toContain('climb_crab');
    expect(passed).toContain('seek_shelter_slow');
    expect(crab.id).not.toBe(pipe.id);
  });

  it('绕到人那一侧，头拐出来对着人喷，喷得中', () => {
    const [stage, , pipe] = rainyPair();
    runUntil(stage, pipe, 'ride_blast', 14);
    let scalds = 0;
    stage.run(3.5, (events) => {
      stage.hunter!.health = 100;
      for (const event of events) if (event.type === 'strike' && event.kind === 'scald') scalds++;
    });
    expect(scalds).toBeGreaterThan(0);
  });

  it('蟹缩到地上时，管子搭在腿外面，不被压在底下', () => {
    const [stage, crab, pipe] = rainyPair();
    runUntil(stage, crab, 'tucked', 14);
    stage.run(1);
    for (const name of ['front_02', 'middle', 'back_03']) {
      const offset = vec3.sub(at(pipe, name), crab.mover.position);
      expect(Math.hypot(offset[0], offset[2]), name).toBeGreaterThan(1.3);
      expect(offset[1], name).toBeGreaterThan(0.08);
    }
  });

  it('盘上去、绕圈的时候身子不会跳', () => {
    const [stage, , pipe] = rainyPair(2);
    stage.step();
    let previous = at(pipe, 'middle');
    let worst = 0;
    stage.run(9, () => {
      const middle = at(pipe, 'middle');
      worst = Math.max(worst, vec3.distance(middle, previous));
      previous = middle;
    });
    expect(pipe.mover.mode).toBe('attached');
    expect(worst).toBeLessThan(0.16);
  });

  it('蟹被掀翻，管子就掉下来', () => {
    const [stage, crab, pipe] = rainyPair();
    runUntil(stage, pipe, 'ride', 10);
    crab.notify('hit:hook');
    const passed = names(record(stage, 1.5));
    expect(passed).toContain('come_out');
    expect(pipe.mover.mode).toBe('walk');
  });

  it('雨停了自己下来接着打', () => {
    const [stage, , pipe] = rainyPair();
    runUntil(stage, pipe, 'ride', 10);
    stage.run(40);
    expect(pipe.mover.mode).toBe('walk');
  });
});
