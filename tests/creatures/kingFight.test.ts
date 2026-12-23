import { describe, expect, it } from 'vitest';
import { type Vec3, vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { FIXED_STEP } from '#engine';
import type { HitOutcome } from '../../src/plugins/creatures/combat/vitals.ts';
import type { CreatureEvent } from '../../src/plugins/creatures/creature/simulation.ts';
import { SCENES } from '../../tools/creatures/scenes.ts';
import { Stage } from '../../tools/creatures/stage.ts';
import { cut, KING, performKing as perform, shoot } from './scenario.ts';

/** 砸桩那段演到这里，腕正卡在地里，秒。 */
const STUCK_AT = 3;

const SUPPORTS = ['arm_l3', 'arm_r3', 'arm_l4', 'arm_r4'];

describe('旧王单人战', () => {
  it('断腕掉下来砸到底下的人，只扣一次，不超过 40', () => {
    const stage = new Stage({ scene: SCENES.arch, hunter: [0, 0, 7], still: true, weather: 20 });
    const king = stage.spawn(KING);
    stage.run(9);
    cut(king, 'arm_l3');
    const landing = king.pose.worldPosition[king.pose.skeleton.indexOf('arm_l3_11')];
    const crushed: number[] = [];
    stage.run(4, (events) => {
      stage.hunter!.position[0] = landing[0];
      stage.hunter!.position[2] = landing[2];
      for (const event of events) {
        if (event.type === 'strike' && event.kind === 'crush') crushed.push(event.damage);
      }
    });
    expect(crushed).toHaveLength(1);
    expect(crushed[0]).toBeLessThanOrEqual(40);
  });

  it('断两条才拽得动，拽下来，淋雨才露出神经冠，雨停后爬回去', () => {
    const stage = new Stage({ scene: SCENES.arch, hunter: [0, 0, 7], still: true, weather: 20 });
    const king = stage.spawn(KING);
    const seen: string[] = [];
    let exposedAt = 0;
    const body = king.pose.skeleton.indexOf('body');
    let [lowest, rebound] = [Infinity, 0];
    const watch = (events: CreatureEvent[]): void => {
      stage.hunter!.health = 100;
      for (const event of events) if (event.type === 'state') seen.push(event.to);
      const id = SUPPORTS[king.vitals.limbs.count('severed')];
      if (stage.time > 9 && king.vitals.limbs.count('severed') < 2) cut(king, id);
      if (king.stateName === 'hang_2' && stage.world.rainIn < 8 && !seen.includes('drag'))
        king.notify('dragged');
      // 还没断够，拽了也没用
      if (king.vitals.limbs.count('severed') < 2) king.notify('dragged');
      if (king.stateName === 'exposed') exposedAt ||= stage.world.rain;
      if (king.stateName !== 'crash') return;
      const height = king.pose.worldPosition[body][1];
      lowest = Math.min(lowest, height);
      rebound = Math.max(rebound, height - lowest);
    };
    stage.run(72, watch);
    expect(king.stateName).toBe('exposed');
    king.notify('recover');
    stage.run(18, watch);
    // 松了手就往下砸，不先弹回去
    expect(rebound).toBeLessThan(0.3);
    const order = ['wake', 'hang', 'severed', 'hang_2', 'drag', 'crash', 'soften', 'exposed', 'retreat'];
    const positions = order.map((state) => seen.indexOf(state));
    expect(positions).not.toContain(-1);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(seen.lastIndexOf('hang_2')).toBeGreaterThan(seen.indexOf('retreat'));
    expect(exposedAt).toBeGreaterThan(0.9);
    expect(king.vitals.fraction).toBeLessThan(1);
  });

  it('断掉的腕不再接伤害，打在它那儿算到还长着的部位上', () => {
    const [stage, king] = perform('king_idle');
    stage.run(1);
    const parts = (): string[] => king.vitals.spheres(king.pose).map(({ part }) => part);
    expect(parts()).toContain('arm_l3');
    const { position } = king.vitals.spheres(king.pose).find(({ part }) => part === 'arm_l3')!;
    king.vitals.limbs.sever('arm_l3');
    expect(parts()).not.toContain('arm_l3');
    const hit = { position, direction: [0, 0, -1], damage: 0, impact: 0, kind: 'hammer' } as const;
    expect(king.receive(hit).part).not.toBe('arm_l3');
  });

  it('腕垂着时打上去使不上劲、它不缩；砸下来卡住了才是弱点，一打就抽', () => {
    const bend = 'arm_l1.bend_c';
    const strikeAt = (seconds: number): Partial<HitOutcome> & { flinch: number } => {
      const [struck, spared] = [perform('king_pound_l'), perform('king_pound_l')];
      for (const [stage] of [struck, spared]) stage.run(seconds);
      const outcome = shoot(struck[1], 'arm_l1', { impact: 1 });
      const [hit, calm] = [struck, spared].map(([stage, king]) => {
        stage.run(0.2);
        return king.values[king.definition.rig.channels.indexOf(bend)];
      });
      return { ...outcome, flinch: Math.abs(hit - calm) };
    };
    expect(strikeAt(0.3)).toMatchObject({ guarded: true, weak: false, flinch: 0 });
    const stuck = strikeAt(STUCK_AT);
    expect(stuck).toMatchObject({ guarded: false, weak: true });
    expect(stuck.flinch).toBeGreaterThan(5);
    // 手生的人赶到时也还来得及
    expect(strikeAt(STUCK_AT + 1.5)).toMatchObject({ weak: true });
  });

  it('砸桩后腕卡住三秒多，一直是弱点；抡它，同侧撑着拱的先松手再断', () => {
    const [stage, king] = perform('king_pound_l');
    const at = new Map<string, number>();
    stage.run(6, (events) => {
      for (const event of events) if (event.type === 'signal') at.set(event.name, stage.time);
      if (at.has('stuck') || !events.some((event) => event.type === 'signal' && event.name === 'impact'))
        return;
      cut(king, 'arm_l1', 60);
      expect(king.vitals.limbs.state('arm_l3')).toBe('loose');
      cut(king, 'arm_l1', 60);
      expect(king.vitals.limbs.state('arm_l3')).toBe('tearing');
    });
    expect(at.get('unstick')! - at.get('stuck')!).toBeCloseTo(3.2, 1);
    expect(king.vitals.limbs.state('arm_l3')).toBe('severed');
    // 外面也收得到，断之前先绷 0.8 秒
    expect(at.get('severed:arm_l3')! - at.get('tearing:arm_l3')!).toBeCloseTo(0.8, 1);
    expect(king.vitals.fraction).toBe(1);
  });

  it('从侧面拽下来，落地时脸朝着人；露冠撑起来，底下站得进人；叫它缓过来才走', () => {
    const stage = new Stage({ scene: SCENES.arch, hunter: [6, 0, 14], still: true, weather: 45 });
    const king = stage.spawn(KING);
    stage.run(9, () => king.stateName === 'asleep' && king.notify('hit'));
    for (const id of ['arm_l3', 'arm_r3']) cut(king, id);
    stage.run(4);
    king.notify('dragged');
    let exposed = 0;
    const at = (bone: string): Vec3 => king.pose.worldPosition[king.pose.skeleton.indexOf(bone)];
    stage.run(40, (events) => {
      if (events.some((event) => event.type === 'state' && event.to === 'grounded')) {
        const aim = vec3.sub(stage.hunter!.position as Vec3, king.mover.position);
        expect(Math.abs(Math.atan2(aim[0], aim[2]) - king.mover.yaw)).toBeLessThan(0.3);
      }
      if (king.stateName !== 'exposed') return;
      exposed += FIXED_STEP;
      if (exposed > 20) king.notify('recover');
      if (exposed < 2) return;
      const [, height] = at('nerve');
      expect(height).toBeGreaterThan(1.5);
      expect(height).toBeLessThan(2.3);
      expect(at('crown')[1]).toBeGreaterThan(2.3);
    });
    expect(exposed).toBeCloseTo(20, 0);
    expect(king.stateName).toMatch(/retreat|hang_2|hide/);
  });

  it.each([1.5, 3, 5])('在一局里照省时间的走法，人站在 %s 米外不动，砸地也砸得中', (distance) => {
    const stage = new Stage({ scene: SCENES.arch, hunter: [0, 0, distance], still: true });
    stage.simulation.attention = 36;
    stage.spawn(KING, { showcase: { show: 'king_pound_l', rest: 1, from: 'hang' } });
    const struck: string[] = [];
    stage.run(4, (events) => {
      for (const event of events) if (event.type === 'strike') struck.push(event.kind);
    });
    expect(struck).toEqual(['pound']);
  });

  it('抓住人的那一下，人就在腕梢上，不会先飞到别处', () => {
    const [stage, king] = perform('king_grab_l');
    let farthest = 0;
    let wasHeld = false;
    stage.run(4, () => {
      if (!king.held) return;
      wasHeld = true;
      const tip = king.pose.worldPosition[king.pose.skeleton.indexOf('arm_l1_tip')];
      farthest = Math.max(farthest, vec3.distance(king.held.position as Vec3, tip));
    });
    expect(wasHeld).toBe(true);
    expect(farthest).toBeLessThan(4);
  });

  it('人残血时隔得久才出下一招，不喷墨也不震地', () => {
    const attacks = (isHurt: boolean): string[] => {
      const stage = new Stage({ scene: SCENES.arch, hunter: [0, 0, 5], still: true, weather: 0 });
      const king = stage.spawn(KING);
      stage.run(9);
      for (const id of ['arm_l3', 'arm_r3']) cut(king, id);
      stage.run(4);
      const used: string[] = [];
      stage.run(60, (events) => {
        stage.hunter!.health = 100;
        stage.hunter!.position.splice(0, 3, 0, 0, 5);
        if (isHurt) king.notify('mercy');
        for (const event of events)
          if (event.type === 'state' && king.tags.includes('attack')) used.push(event.to);
      });
      return used;
    };
    const [usual, eased] = [attacks(false), attacks(true)];
    expect(eased.length).toBeGreaterThan(2);
    expect(eased.length).toBeLessThan(usual.length * 0.8);
    expect(eased).not.toContain('ink');
    expect(eased).not.toContain('quake');
  });

  it('被钢缆绷着就不出招，松了再打；趴着被打死，最后停在死透', () => {
    const stage = new Stage({ scene: SCENES.arch, hunter: [0, 0, 6], still: true, weather: 0 });
    const king = stage.spawn(KING);
    stage.run(9);
    for (const id of ['arm_l3', 'arm_r3']) cut(king, id);
    stage.run(4);
    king.notify('tether');
    stage.run(10);
    expect(king.stateName).toBe('tethered');
    king.notify('untether');
    stage.run(FIXED_STEP * 2);
    expect(king.stateName).toBe('hang_2');
    king.notify('dragged');
    stage.run(9);
    expect(king.stateName).toBe('grounded');
    king.vitals.health = 1;
    const nerve = king.pose.worldPosition[king.pose.skeleton.indexOf('nerve')];
    king.receive({ position: nerve, direction: [0, 0, -1], damage: 60, impact: 1, kind: 'hammer' });
    const seen: string[] = [];
    stage.run(11, (events) => {
      for (const event of events) if (event.type === 'state') seen.push(event.to);
    });
    expect(seen).toEqual(['death_down', 'dead']);
  });

  it('每三招至少砸一次桩', () => {
    const stage = new Stage({ scene: SCENES.arch, hunter: [0, 0, 5], still: true, weather: 0 });
    stage.spawn(KING);
    const attacks: string[] = [];
    stage.run(62, (events) => {
      stage.hunter!.health = 100;
      vec3.copy([0, 0, 5], stage.hunter!.position);
      for (const event of events) {
        if (event.type === 'state' && /^(sweep|pound|grab)/.test(event.to)) attacks.push(event.to);
      }
    });
    expect(attacks.length).toBeGreaterThan(6);
    for (let i = 0; i + 4 <= attacks.length; i++) {
      expect(attacks.slice(i, i + 4).join(), `第 ${i} 招起`).toContain('pound');
    }
  });
});
