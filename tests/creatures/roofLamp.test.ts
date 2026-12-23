import { describe, expect, it } from 'vitest';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { rotate, type Vec3, vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { SCENES } from '../../tools/creatures/scenes.ts';
import { Stage } from '../../tools/creatures/stage.ts';

const LAMP = 'roof_lamp';
const BEAM = 3.6;

function perform(show: string, hunter: [number, number, number] = [0, 0, 1.2]): [Stage, Creature] {
  const stage = new Stage({ scene: SCENES.beams, hunter, still: true });
  return [stage, stage.spawn(LAMP, { showcase: { show, rest: 1, from: 'stalk' } })];
}

const bone = ({ pose }: Creature, name: string): Readonly<Vec3> =>
  pose.worldPosition[pose.skeleton.indexOf(name)];
/** 灯身相对挂点往人那边（+Z）偏了多少米。 */
const swing = (lamp: Creature): number => bone(lamp, 'body')[2] - bone(lamp, 'neck_tip')[2];

function live(hunter: [number, number, number], weather = 16): [Stage, Creature, string[]] {
  const stage = new Stage({ scene: SCENES.beams, hunter, still: true, weather, seed: 2 });
  const lamp = stage.spawn(LAMP);
  return [stage, lamp, []];
}

function until(stage: Stage, lamp: Creature, state: string, limit: number): number {
  const start = stage.time;
  while (lamp.stateName !== state && stage.time - start < limit) stage.step();
  expect(lamp.stateName).toBe(state);
  return stage.time;
}

const strike = (lamp: Creature, damage: number, impact: number): void => {
  const sac = lamp.vitals.spheres(lamp.pose).find(({ part }) => part === 'sac')!;
  lamp.receive({ position: sac.position, direction: [0, 0, -1], damage, impact, kind: 'bullet' });
};

describe('挂檐灯', () => {
  it('没人打，淋完整场雨还是满血', () => {
    const [stage, lamp] = live([0, 0, 40]);
    const passed = new Set<string>();
    stage.run(75, () => passed.add(lamp.stateName));
    expect(passed).toContain('shelter');
    expect(lamp.vitals.fraction).toBe(1);
  });

  it('不管怎么荡，爪子一直抓在梁上', () => {
    const [stage, lamp] = perform('lamp_whip');
    stage.run(0.5);
    stage.run(3, () => expect(bone(lamp, 'neck_tip')[1]).toBeCloseTo(BEAM, 1));
  });

  it('甩链先往反方向荡，再甩过去，过头以后荡回来两下', () => {
    const [stage, lamp] = perform('lamp_whip');
    const track: number[] = [];
    stage.run(1);
    stage.run(2.6, () => track.push(swing(lamp)));
    const back = Math.min(...track.slice(0, 40));
    expect(back).toBeLessThan(-0.25);
    const peak = track.indexOf(Math.max(...track.slice(0, 80)));
    expect(track[peak]).toBeGreaterThan(0.45);
    // 荡回反方向，再荡过来一次，一次比一次小。
    const returned = Math.min(...track.slice(peak));
    const again = Math.max(...track.slice(track.indexOf(returned, peak)));
    expect(returned).toBeLessThan(-0.3);
    expect(again).toBeGreaterThan(0.1);
    expect(-returned).toBeLessThan(track[peak]);
    expect(again).toBeLessThan(-returned);
  });

  it('倒完水一下轻了：往上弹，再垂下来', () => {
    const [stage, lamp] = perform('lamp_pour');
    const height = (): number => bone(lamp, 'body')[1];
    stage.run(1 + 1.6);
    const before = height();
    let top = -Infinity;
    stage.run(0.6, () => (top = Math.max(top, height())));
    expect(top - before).toBeGreaterThan(0.15);
    stage.run(0.6);
    expect(height()).toBeLessThan(before - 0.1);
  });

  it('底下的人站满 1.2 秒才倒，倒下来的水打得到人', () => {
    const [stage, lamp] = live([0.1, 0, 0]);
    until(stage, lamp, 'stalk', 8);
    const arrived = stage.time;
    expect(until(stage, lamp, 'pour', 8) - arrived).toBeGreaterThanOrEqual(1.2);
    const kinds: string[] = [];
    stage.run(2.2, (events) => {
      for (const event of events) if (event.type === 'strike') kinds.push(event.kind);
    });
    expect(kinds).toEqual(['scald']);
  });

  it('站远了就不倒', () => {
    const [stage, lamp] = live([0.5, 0, 1.9]);
    stage.run(25, () => expect(lamp.stateName).not.toBe('pour'));
  });

  it('打断吊爪会掉下来，晕过去，再满地爬，最后跳回梁上', () => {
    const [stage, lamp] = live([0.1, 0, 0.4]);
    until(stage, lamp, 'loom', 10);
    strike(lamp, 1, 40);
    until(stage, lamp, 'stunned', 1.5);
    expect(lamp.mover.mode).toBe('walk');
    expect(lamp.mover.position[1]).toBeLessThan(0.1);
    until(stage, lamp, 'spider', 4);
    until(stage, lamp, 'grab', 40);
    expect(lamp.mover.hung).toBe(true);
  });

  it('罩头骑在人头上，挨一下就掉', () => {
    const [stage, lamp] = live([0.4, 0, 1.6]);
    until(stage, lamp, 'loom', 10);
    strike(lamp, 1, 40);
    until(stage, lamp, 'hooded', 40);
    stage.run(0.5);
    const { position } = stage.hunter!;
    expect(vec3.distance([lamp.mover.position[0], 0, lamp.mover.position[2]], position)).toBeLessThan(0.05);
    expect(lamp.mover.position[1]).toBeGreaterThan(1.4);
    strike(lamp, 5, 1);
    until(stage, lamp, 'hood_off', 0.2);
    until(stage, lamp, 'recover', 1);
  });

  it('死了把肋一条条收拢，瞳孔剩一条线，光灭掉', () => {
    const [stage, lamp] = live([0.1, 0, 0.4]);
    until(stage, lamp, 'loom', 10);
    strike(lamp, 500, 1);
    until(stage, lamp, 'dead', 5);
    stage.run(1);
    const center = bone(lamp, 'body');
    for (const id of ['l1', 'l4', 'r2', 'r3']) {
      const foot = bone(lamp, `leg_${id}_foot`);
      expect(Math.hypot(foot[0] - center[0], foot[2] - center[2])).toBeLessThan(0.1);
    }
    expect(lamp.emitters.get('glow')).toBeLessThan(0.1);
  });

  it.each(['lamp_whip', 'lamp_slip', 'lamp_pour'])('%s：灯囊歪得有限，水越满越稳', (show) => {
    const [stage, lamp] = perform(show);
    const { skeleton } = lamp.pose;
    let worst = 0;
    stage.run(4, () => {
      const upright = rotate([0, 1, 0], lamp.pose.rotation[skeleton.indexOf('sac')])[1];
      worst = Math.max(worst, Math.acos(Math.min(1, upright)));
    });
    expect((worst * 180) / Math.PI).toBeLessThanOrEqual(25.01);
  });

  it.each(['lamp_stun', 'lamp_crouch', 'lamp_death_ground', 'lamp_spider'])(
    '%s：帽檐和灯囊不插进地里',
    (show) => {
      const stage = new Stage({ hunter: [0, 0, 1.4], still: true });
      const lamp = stage.spawn(LAMP, { showcase: { show, rest: 1, from: 'spider' } });
      let sac = Infinity;
      let rim = Infinity;
      stage.run(4, () => {
        const { pose } = lamp;
        const tilt = rotate([0, 1, 0], pose.worldRotation[pose.skeleton.indexOf('body')])[1];
        rim = Math.min(rim, bone(lamp, 'body')[1] - 0.2 * tilt - 0.3 * Math.sqrt(Math.max(0, 1 - tilt ** 2)));
        sac = Math.min(sac, bone(lamp, 'sac')[1]);
      });
      expect(rim).toBeGreaterThan(-0.02);
      // 囊半径 0.17，软的能压扁一点
      expect(sac).toBeGreaterThan(0.1);
    },
  );

  it('倒地死亡朝倒下的那边去，不先往反方向猛甩', () => {
    const stage = new Stage({ hunter: [0, 0, 1.4], still: true });
    const lamp = stage.spawn(LAMP, { showcase: { show: 'lamp_death_ground', rest: 1, from: 'spider' } });
    const roll = lamp.definition.rig.channels.indexOf('body.roll');
    const rolls: number[] = [];
    stage.run(2.6, () => rolls.push(lamp.values[roll]));
    expect(Math.max(...rolls)).toBeGreaterThan(70);
    expect(Math.min(...rolls)).toBeGreaterThan(-15);
  });
});
