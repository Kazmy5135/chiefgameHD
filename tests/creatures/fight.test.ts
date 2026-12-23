import { describe, expect, it } from 'vitest';
import { FIXED_STEP } from '#engine';
import { Pacing, pacingSchema } from '../../src/plugins/creatures/behavior/pacing.ts';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import type { Target } from '../../src/plugins/creatures/creature/surroundings.ts';
import { horizontalDistance, type Vec3, vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { SCENES } from '../../tools/creatures/scenes.ts';
import { Stage } from '../../tools/creatures/stage.ts';
import { names, record, runUntil, shoot } from './scenario.ts';

const ROOF = { min: [-2, 0, -2], max: [2, 3, 2] };
const hook = (creature: Creature, part: string): void => {
  shoot(creature, part, { kind: 'hook', damage: 5, impact: 10 });
};
/** 玩法那边的拽法：站在地上的，每步直接把它往人跟前挪一点。 */
const reel = (stage: Stage, creature: Creature, seconds: number): string[] =>
  names(
    record(stage, seconds, () => {
      const { mover } = creature;
      const way = vec3.sub(stage.hunter!.position, mover.position);
      const left = Math.hypot(way[0], way[2]) - 1.8;
      if (mover.mode !== 'walk' || left <= 0) return;
      const step = Math.min(left, 2 * FIXED_STEP) / Math.hypot(way[0], way[2]);
      mover.position[0] += way[0] * step;
      mover.position[2] += way[2] * step;
    }),
  );

describe('沸蟹挨钩子', () => {
  it('缩着壳也能钩翻，拽到雨里就烫，翻着死的一直翻着', () => {
    const stage = new Stage({ weather: 60, hunter: [0, 0, 7], still: true, shelters: [ROOF] });
    const crab = stage.spawn('kettle_crab', { scaldFactor: 2.5 });
    runUntil(stage, crab, 'tucked', 9);
    hook(crab, 'shell');
    expect(crab.vitals.fraction).toBeGreaterThan(0.99);
    const states = reel(stage, crab, 8);
    expect(crab.mover.position[2]).toBeGreaterThan(2);
    expect(states).toContain('death_flipped');
    stage.run(2);
    const { pose } = crab;
    const belly = pose.worldPosition[pose.skeleton.indexOf('belly_3')][1];
    expect(belly).toBeGreaterThan(pose.worldPosition[pose.skeleton.indexOf('body')][1]);
  });

  it('冲完一趟会掀壳透气，这时打油脂囊是弱点；打在壳上溅火星', () => {
    const stage = new Stage({ weather: 16, hunter: [5, 0, 0], still: true });
    const crab = stage.spawn('kettle_crab');
    expect(shoot(crab, 'shell', { damage: 52 })).toMatchObject({
      plated: true,
      weak: false,
    });
    runUntil(stage, crab, 'winded', 40);
    stage.run(1.5);
    expect(shoot(crab, 'fat', { damage: 52 })).toMatchObject({ plated: false, weak: true, damage: 104 });
  });
});

describe('轻的怪被钩着拽过来', () => {
  it('挂着的灯掉在人跟前，晕着', () => {
    const stage = new Stage({ scene: SCENES.beams, hunter: [0, 0, 6], still: true, weather: 16 });
    const lamp = stage.spawn('roof_lamp');
    stage.run(0.5);
    hook(lamp, 'sac');
    runUntil(stage, lamp, 'stunned', 2);
    expect(horizontalDistance(lamp.mover.position, [0, 0, 6])).toBeLessThan(2.2);
  });

  it('地上的管子绷成一条直棍，拽到人跟前就停', () => {
    const stage = new Stage({ hunter: [0, 0, 7], still: true, weather: 16 });
    const pipe = stage.spawn('pipe_worm', { yaw: Math.PI / 2 });
    stage.run(0.5);
    hook(pipe, 'segment_middle');
    reel(stage, pipe, 3);
    expect(pipe.stateName).toBe('stiff');
    const gap = horizontalDistance(pipe.mover.position, stage.hunter!.position);
    expect(gap).toBeGreaterThan(0.8);
    expect(gap).toBeLessThan(2.5);
  });
});

describe('一直睡着的老汽包', () => {
  it('下雨时躲在它肚子底下、打它，都不醒', () => {
    const stage = new Stage({ weather: 62, hunter: [0, 0, 0], still: true });
    const boiler = stage.spawn('old_boiler', { isDormant: true });
    const states = record(stage, 12, () => shoot(boiler, 'seam_2', { damage: 1, impact: 5 }));
    expect(states).toEqual([]);
    expect(boiler.mover.position[1]).toBeCloseTo(0, 1);
  });
});

describe('滚着的人', () => {
  it('打不着也抓不住，怪不会抱着空气演下去', () => {
    const stage = new Stage({ weather: 16 });
    const crab = stage.spawn('kettle_crab');
    const prey = { id: 'prey', position: [0, 0, 1.9], velocity: [0, 0, 0], radius: 0.35, height: 1.8 };
    const evaded: boolean[] = [];
    for (let i = 0; i < 25 / FIXED_STEP; i++) {
      const targets = [{ ...prey, isEvading: true }];
      for (const event of stage.simulation.step({ ...stage.world, targets }, FIXED_STEP))
        if (event.type === 'strike') evaded.push(event.evaded);
      expect(crab.held).toBeUndefined();
      expect(crab.stateName).not.toBe('hold');
    }
    expect(evaded.length).toBeGreaterThan(0);
    expect(evaded).not.toContain(false);
  });
});

describe('几只小怪排队出手', () => {
  const RULES = pacingSchema.parse({
    strikers: 2,
    weak: { health: 0.25, strikers: 1, rest: 4 },
    scalded: { strikers: 0 },
    reserved: [{ min: [40, 40], max: [50, 50] }],
  });

  /** 五只蟹围着一个人，数同时出手的最多几只、两次起手隔多久。 */
  function crowd(health: number): { most: number; strikes: number } {
    const stage = new Stage({ weather: 16, seed: 3 });
    const target = { id: 'prey', position: [0, 0, 0], velocity: [0, 0, 0], radius: 0.35, height: 1.8 };
    const { simulation } = stage;
    simulation.pacing = new Pacing(RULES);
    const crabs = [0, 1, 2, 3, 4].map((i) => {
      const angle = (i / 5) * 2 * Math.PI;
      const position: Vec3 = [Math.sin(angle) * 6, 0, Math.cos(angle) * 6];
      return stage.spawn('kettle_crab', { position, yaw: angle + Math.PI });
    });
    let most = 0;
    let strikes = 0;
    let before = 0;
    for (let i = 0; i < 30 / FIXED_STEP; i++) {
      simulation.step({ ...stage.world, targets: [{ ...target, healthFraction: health }] }, FIXED_STEP);
      const busy = crabs.filter(({ tags }) => tags.includes('attack')).length;
      most = Math.max(most, busy);
      strikes += Math.max(0, busy - before);
      before = busy;
    }
    return { most, strikes };
  }

  it('平时最多两只一起上，残血时一只，还要歇一会儿', () => {
    const [full, weak] = [crowd(1), crowd(0.2)];
    expect(full.most).toBe(2);
    expect(weak.most).toBe(1);
    expect(weak.strikes).toBeGreaterThan(0);
    expect(weak.strikes).toBeLessThan(full.strikes);
  });

  it('他淋着雨、站在留给 Boss 的地方，都不动手', () => {
    const pacing = new Pacing(RULES);
    const at = (position: Vec3): Target => ({
      id: 'prey',
      position,
      velocity: [0, 0, 0],
      radius: 0.35,
      height: 1.8,
    });
    const { world } = new Stage({ weather: 16 });
    expect(pacing.allows(at([0, 0, 0]), 1, [], world)).toBe(true);
    expect(pacing.allows(at([0, 0, 0]), 1, [], { ...world, rain: 1 })).toBe(false);
    expect(pacing.allows(at([45, 0, 45]), 1, [], world)).toBe(false);
  });
});
