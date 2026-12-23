import { describe, expect, it } from 'vitest';
import type { CreatureEvent } from '../../src/plugins/creatures/creature/simulation.ts';
import type { Ground } from '../../src/plugins/creatures/creature/ground.ts';
import { vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { Stage } from '../../tools/creatures/stage.ts';

const SHELTER = { min: [6, -1, -4], max: [14, 3, 4] };

/** 每只怪依次进过哪些状态，以及进去时是天气一轮的第几秒。 */
function follow(
  stage: Stage,
  weather: number,
  seconds: number,
): { creature: number; to: string; at: number }[] {
  const log: { creature: number; to: string; at: number }[] = [];
  stage.run(seconds, (events) => {
    for (const event of events) {
      if (event.type !== 'state') continue;
      log.push({ creature: event.creature, to: event.to, at: (weather + stage.time) % 90 });
    }
  });
  return log;
}

describe('沸蟹', () => {
  it('雨前往屋檐挪，下雨前收好腿，停雨约 4 秒后掀壳', () => {
    const stage = new Stage({ weather: 40, hunter: [0, 0, 6], shelters: [SHELTER] });
    const crab = stage.spawn('kettle_crab');
    const log = follow(stage, 40, 62);
    const at = (state: string): number => log.find(({ to }) => to === state)!.at;
    expect(at('seek_shelter')).toBeGreaterThanOrEqual(52);
    expect(at('tuck')).toBeLessThan(64);
    expect(at('untuck')).toBeGreaterThan(3);
    expect(at('vent')).toBeLessThan(7);
    expect(crab.vitals.health).toBe(420);
  });

  it('被钩子掀翻后腹甲露出来，淋雨掉血；翻回来接着打', () => {
    const stage = new Stage({ weather: 20, hunter: [0, 0, 6] });
    const crab = stage.spawn('kettle_crab');
    stage.run(1);
    const hook = { position: [1, 1, 0], direction: [-1, 0.5, 0], damage: 0, impact: 5, kind: 'hook' };
    crab.receive(hook);
    stage.run(1.5);
    expect(crab.stateName).toBe('flipped');
    const belly = crab.vitals.spheres(crab.pose).find(({ part }) => part === 'belly')!;
    const shot = { position: belly.position, direction: [0, -1, 0], damage: 70, impact: 5, kind: 'bullet' };
    expect(crab.receive(shot)).toMatchObject({ part: 'belly', damage: 140 });
    const log = follow(stage, 21.5, 9);
    expect(log.map(({ to }) => to)).toEqual(expect.arrayContaining(['right', 'stalk']));
  });

  it('下雨时还翻着就会被烫伤，收好腿就不会', () => {
    const scalded = (flip: boolean): number => {
      const stage = new Stage({ weather: flip ? 62.5 : 55, hunter: [0, 0, 6] });
      const crab = stage.spawn('kettle_crab');
      stage.run(1 / 60);
      if (flip)
        crab.receive({ position: [1, 1, 0], direction: [-1, 0.5, 0], damage: 0, impact: 5, kind: 'hook' });
      stage.run(flip ? 4 : 20);
      return 420 - crab.vitals.health;
    };
    expect(scalded(true)).toBeGreaterThan(0);
    expect(scalded(false)).toBe(0);
  });

  it('壳上挨枪只掉一点血，血打光就死，死后不再动手', () => {
    const stage = new Stage({ weather: 20, hunter: [0, 0, 6] });
    const crab = stage.spawn('kettle_crab');
    stage.run(0.5);
    const top = { position: [0, 1.9, 0], direction: [0, -1, 0], damage: 70, impact: 10, kind: 'bullet' };
    expect(crab.receive(top)).toMatchObject({ part: 'shell', damage: 3.5 });
    crab.receive({
      ...top,
      position: crab.pose.worldPosition[crab.pose.skeleton.indexOf('body')],
      damage: 9999,
    });
    crab.receive({ ...top, damage: 99999 });
    const events: CreatureEvent[] = [];
    stage.run(6, (step) => events.push(...step));
    expect(crab.stateName).toBe('death');
    expect(events.some(({ type }) => type === 'strike')).toBe(false);
  });

  it('夹住人举起来，再甩出去', () => {
    const stage = new Stage({ weather: 3, hunter: [0, 0, 2.6], still: true });
    const crab = stage.spawn('kettle_crab');
    let highest = 0;
    let thrown: CreatureEvent | undefined;
    const start = [0, 0, 0];
    for (let i = 0; i < 60 * 50 && !thrown; i++) {
      const wasHeld = crab.held !== undefined;
      thrown = stage.step().find((event) => event.type === 'strike' && crab.stateName === 'throw');
      if (wasHeld) highest = Math.max(highest, stage.hunter!.position[1]);
      vec3.copy(stage.hunter!.position, start);
    }
    expect(highest).toBeGreaterThan(0.2);
    expect(thrown).toBeDefined();
    stage.run(1.2);
    expect(crab.held).toBeUndefined();
    expect(vec3.distance(stage.hunter!.position, start)).toBeGreaterThan(1.5);
    expect(stage.hunter!.position[1]).toBe(0);
  });

  it('韧性打光就趔趄；打一条腿，只有那条腿明显缩', () => {
    const stage = new Stage({ weather: 20, hunter: [0, 0, 6] });
    const crab = stage.spawn('kettle_crab');
    const twin = new Stage({ weather: 20, hunter: [0, 0, 6] });
    const untouched = twin.spawn('kettle_crab');
    const hitLeg = (impact: number): void => {
      const { position } = crab.vitals.spheres(crab.pose).find(({ part }) => part === 'leg_l1')!;
      const result = crab.receive({ position, direction: [-1, 0, 0], damage: 10, impact, kind: 'bullet' });
      expect(result.part).toBe('leg_l1');
    };
    stage.run(0.5);
    twin.run(0.5);
    hitLeg(20);
    let near = 0;
    let far = 0;
    const { skeleton } = crab.pose;
    const moved = (bone: string): number => {
      const index = skeleton.indexOf(bone);
      return vec3.distance(crab.pose.worldPosition[index], untouched.pose.worldPosition[index]);
    };
    for (let i = 0; i < 20; i++) {
      stage.step();
      twin.step();
      near = Math.max(near, moved('leg_l1_foot'));
      far = Math.max(far, moved('leg_r3_foot'));
    }
    expect(near).toBeGreaterThan(0.05);
    expect(near).toBeGreaterThan(far * 3);
    hitLeg(500);
    stage.step();
    expect(crab.stateName).toBe('stagger');
  });

  it('遇到高出 1.3 米的平台会爬上去，脚踩在两级地面上都不滑', () => {
    const ledge: Ground = {
      project: ([x, , z]) => ({ position: [x, z > 4 ? 0.5 : -0.8, z], normal: [0, 1, 0] }),
    };
    const stage = new Stage({ weather: 16, hunter: [0, 0.5, 9], ground: ledge, still: true });
    const crab = stage.spawn('kettle_crab', { position: [0, -0.8, 0] });
    let slide = 0;
    const states = new Set<string>();
    stage.run(30, () => {
      slide = Math.max(slide, crab.legError);
      states.add(crab.stateName);
    });
    expect([...states]).toContain('climb');
    expect(crab.mover.position[1]).toBeGreaterThan(0.4);
    expect(slide).toBeLessThan(0.02);
  });
});

describe('假铆钉', () => {
  it('雨前跳进蟹壳底下，跟着蟹走，到棚边再爬上去啃', () => {
    const stage = new Stage({ weather: 52, hunter: [0, 0, 3], shelters: [SHELTER] });
    stage.addSlots('roof_rivet', {
      from: [6.5, 3, -3],
      step: [0.7, 0, 0.55],
      count: 10,
      up: [0, 1, 0],
      forward: [0, 0, 1],
    });
    const crab = stage.spawn('kettle_crab', { position: [2, 0, 1] });
    const rivets = [0, 1, 2, 3].map((i) => stage.spawn('false_rivet', { position: [i * 0.6 - 2, 0, -1.5] }));
    let riders = 0;
    let gap = 0;
    let gnawed = 0;
    stage.run(16, (events) => {
      gnawed += events.filter((event) => event.type === 'signal' && event.name === 'gnaw').length;
      const riding = rivets.filter(({ stateName }) => stateName === 'riding');
      riders = Math.max(riders, riding.length);
      for (const { mover } of riding) gap = Math.max(gap, vec3.distance(mover.position, crab.mover.position));
    });
    expect(riders).toBeGreaterThanOrEqual(3);
    // 挂着时一直贴在蟹身上，不会掉队。
    expect(gap).toBeLessThan(2);
    expect(gnawed).toBeGreaterThan(5);
  });

  it('人走远了就爬回墙上，重新装成钉子', () => {
    const stage = new Stage({ weather: 5, hunter: [-2, 0, 1.5], still: true });
    const wall = { from: [-2, 1.2, -1.2], step: [0.6, 0, 0], count: 3, up: [0, 0, 1], forward: [0, -1, 0] };
    stage.addSlots('wall_rivet', wall);
    const rivets = [0, 1, 2].map((i) =>
      stage.spawn('false_rivet', { position: [i * 0.6 - 2, 1.2, -1.2], slot: 'wall_rivet' }),
    );
    stage.run(5);
    expect(rivets.every(({ mover }) => mover.mode !== 'attached')).toBe(true);
    vec3.copy([30, 0, 30], stage.hunter!.position);
    stage.run(20);
    expect(rivets.map(({ stateName }) => stateName)).toEqual(
      expect.arrayContaining([expect.stringMatching(/embedded|glance/)]),
    );
    expect(rivets.every(({ mover }) => mover.mode === 'attached')).toBe(true);
  });

  it('蟹壳底下挤满了，抢不到的下雨时趴平装钉子', () => {
    const stage = new Stage({ weather: 50, shelters: [SHELTER] });
    stage.spawn('kettle_crab', { position: [3, 0, 0] });
    const rivets = Array.from({ length: 14 }, (_, i) =>
      stage.spawn('false_rivet', { position: [(i % 7) * 0.6 - 2, 0, i < 7 ? 2 : -2] }),
    );
    const log = follow(stage, 50, 17);
    expect(rivets.filter(({ stateName }) => stateName === 'riding').length).toBeGreaterThanOrEqual(8);
    expect(log.some(({ to }) => to === 'flatten')).toBe(true);
  });

  it('一整排从最近的开始一颗接一颗睁眼；一碰就死', () => {
    const stage = new Stage({ weather: 20, hunter: [-2, 0, 1.5], still: true });
    stage.addSlots('wall_rivet', {
      from: [-2, 1.2, -1.2],
      step: [0.6, 0, 0],
      count: 8,
      up: [0, 0, 1],
      forward: [0, -1, 0],
    });
    const rivets = Array.from({ length: 8 }, (_, i) =>
      stage.spawn('false_rivet', { position: [i * 0.6 - 2, 1.2, -1.2], slot: 'wall_rivet' }),
    );
    const alerts = follow(stage, 20, 1.5).filter(({ to }) => to === 'alert');
    expect(alerts).toHaveLength(8);
    const order = alerts.map(({ creature }) => creature);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(new Set(alerts.slice(-3).map(({ at }) => at)).size).toBe(3);

    const [first] = rivets;
    first.receive({
      position: first.mover.position,
      direction: [0, 0, 1],
      damage: 30,
      impact: 5,
      kind: 'bullet',
    });
    stage.run(0.1);
    expect(first.stateName).toBe('death');
  });

  it('同时出手的不超过设定的只数', () => {
    const stage = new Stage({ weather: 16, hunter: [0, 0, 3] });
    const rivets = Array.from({ length: 10 }, (_, i) =>
      stage.spawn('false_rivet', { position: [Math.sin(i) * 2.5, 0, 3 + Math.cos(i) * 2.5] }),
    );
    let most = 0;
    stage.run(30, () => {
      most = Math.max(
        most,
        rivets.filter(({ stateName }) => ['leap_ready', 'leap'].includes(stateName)).length,
      );
    });
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(2);
  });
});

describe('占位猎手', () => {
  const pin = { kind: 'pin', damage: 1, push: [0, 0, 0] };
  const walkAfter = (gaps: readonly number[]): number => {
    const stage = new Stage({ hunter: [0, 0, 0] });
    const hunter = stage.hunter!;
    for (const gap of gaps) {
      hunter.receive(pin);
      stage.run(gap);
    }
    const from = [...hunter.position];
    stage.run(1);
    return vec3.distance(from, hunter.position);
  };

  it('三颗钉几乎同时扎中才定住，1.5 秒后恢复', () => {
    expect(walkAfter([0.1, 0.1, 0.3])).toBeLessThan(0.05);
    expect(walkAfter([0.5, 0.5, 0.3])).toBeGreaterThan(1);
    expect(walkAfter([0.1, 0.1, 1.6])).toBeGreaterThan(1);
  });
});

describe('重现和不同步', () => {
  const trace = (seed: number, count: number): number[][] => {
    const stage = new Stage({ seed, weather: 16, hunter: [0, 0, 8] });
    const crabs = Array.from({ length: count }, (_, i) =>
      stage.spawn('kettle_crab', { position: [i * 9, 0, 0] }),
    );
    stage.run(3);
    return crabs.map(({ values }) => Array.from(values));
  };

  it('同一个种子每次结果完全一样', () => {
    expect(trace(5, 1)).toEqual(trace(5, 1));
  });

  it('同时出场的两只动作不一样', () => {
    const [a, b] = trace(5, 2);
    const differing = a.filter((value, i) => Math.abs(value - b[i]) > 1e-3).length;
    expect(differing).toBeGreaterThan(a.length / 4);
  });
});
