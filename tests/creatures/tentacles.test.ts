import { describe, expect, it } from 'vitest';
import { FIXED_STEP } from '#engine';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { rotate, type Vec3, vec3 } from '../../src/plugins/creatures/math/vector.ts';
import type { Tentacle } from '../../src/plugins/creatures/modules/tentacle.ts';
import { SCENES } from '../../tools/creatures/scenes.ts';
import { Stage } from '../../tools/creatures/stage.ts';

const KING = 'eaves_sovereign';
const SUPPORTS = ['arm_l3', 'arm_r3', 'arm_l4', 'arm_r4'];

function perform(show: string, hunter: [number, number, number] = [1, 0, 5]): [Stage, Creature] {
  const stage = new Stage({ scene: SCENES.arch, hunter, still: true });
  return [stage, stage.spawn(KING, { showcase: { show, rest: 1, from: 'hang' } })];
}

const arm = (creature: Creature, id: string): Tentacle => creature.appendages.tentacles.get(id)!;
/** 从腹面砍：背面有铁皮。 */
const cut = (creature: Creature, id: string, damage = 900): void => {
  const { pose } = creature;
  const bone = pose.skeleton.indexOf(`${id}_06`);
  const back = rotate([0, 1, 0], pose.worldRotation[bone]);
  const position = vec3.addScaled(pose.worldPosition[bone], back, -0.2);
  creature.receive({ position, direction: back, damage, impact: 1, kind: 'slash' });
};

/** 记下一个节点相对腕根的水平方位，弧度，不折回。 */
function bearings(node: (tentacle: Tentacle) => number): (tentacle: Tentacle) => number {
  let last: number | undefined;
  return (tentacle) => {
    const offset = vec3.sub(tentacle.strand.points[node(tentacle)], tentacle.strand.points[0]);
    let angle = Math.atan2(offset[0], offset[2]);
    while (last !== undefined && angle - last > Math.PI) angle -= 2 * Math.PI;
    while (last !== undefined && last - angle > Math.PI) angle += 2 * Math.PI;
    last = angle;
    return angle;
  };
}

describe('触腕', () => {
  it('横扫时根先走，中段后走，梢最后甩过来而且最快', () => {
    const [stage, king] = perform('king_sweep_l');
    stage.run(2.1);
    const tip = arm(king, 'arm_l1').strand.points.length - 1;
    const nodes = [3, 8, tip];
    const readers = nodes.map((node) => bearings(() => node));
    const crossed: number[] = [];
    const fastest = [0, 0, 0];
    const before = nodes.map((node) => [...arm(king, 'arm_l1').strand.points[node]]);
    stage.run(1.2, () => {
      const tentacle = arm(king, 'arm_l1');
      readers.forEach((read, i) => {
        if (read(tentacle) < 0.35) crossed[i] ??= stage.time;
        const point = tentacle.strand.points[nodes[i]];
        fastest[i] = Math.max(fastest[i], vec3.distance(point, before[i]) / FIXED_STEP);
        before[i] = [...point];
      });
    });
    expect(crossed[1]).toBeGreaterThan(crossed[0]);
    expect(crossed[2]).toBeGreaterThan(crossed[1]);
    expect(fastest[2]).toBeGreaterThan(fastest[1]);
    expect(fastest[1]).toBeGreaterThan(fastest[0]);
  });

  it('甩过去会冲过头再荡回来', () => {
    const [stage, king] = perform('king_sweep_l');
    stage.run(2.3);
    const read = bearings(() => 14);
    const angles: number[] = [];
    stage.run(1.3, () => angles.push(read(arm(king, 'arm_l1'))));
    expect(Math.min(...angles)).toBeLessThan(angles.at(-1)! - 0.15);
  });

  it('待机时几条腕的梢各动各的', () => {
    const [stage, king] = perform('king_idle');
    stage.run(4);
    const ids = ['arm_l1', 'arm_r1', 'arm_l2', 'arm_r2'];
    const tracks = ids.map((): number[] => []);
    stage.run(20, () =>
      ids.forEach((id, i) => {
        const { points } = arm(king, id).strand;
        // 扣掉身体的起伏，只看腕自己。
        tracks[i].push(points.at(-1)![0] - points[0][0]);
      }),
    );
    for (let i = 0; i < ids.length; i++) {
      expect(Math.max(...tracks[i]) - Math.min(...tracks[i])).toBeGreaterThan(0.15);
      for (let j = i + 1; j < ids.length; j++) {
        expect(Math.abs(correlation(tracks[i], tracks[j])), `${ids[i]} 和 ${ids[j]}`).toBeLessThan(0.75);
      }
    }
  });

  it('抓着拱石的腕，身体再晃，抓的那一点也不滑', () => {
    const [stage, king] = perform('king_quake');
    stage.run(0.5);
    let worst = 0;
    stage.run(4, () => {
      for (const id of SUPPORTS) {
        const { hand, contactPoint, strand } = arm(king, id);
        if (!hand.settled) continue;
        const thickness = strand.radii[strand.bones.length - 4];
        const gap = vec3.distance(contactPoint as Vec3, hand.hold!.position as Vec3) - thickness;
        worst = Math.max(worst, Math.abs(gap));
      }
    });
    expect(worst).toBeLessThan(0.02);
  });

  it('卷住人以后，腕贴着他绕过大半圈', () => {
    const [stage, king] = perform('king_grab_l');
    stage.run(1 + 1.75);
    const tentacle = arm(king, 'arm_l1');
    expect(king.held?.target).toBe('hunter');
    const { points, radii } = tentacle.strand;
    const [x, , z] = tentacle.graspCenter;
    const wound = points.slice(-7);
    let turned = 0;
    wound.forEach((point, i) => {
      const gap = Math.hypot(point[0] - x, point[2] - z) - stage.hunter!.radius;
      expect(gap).toBeGreaterThan(-0.05);
      expect(gap).toBeLessThan(radii[8] + 0.12);
      if (i === 0) return;
      const before = Math.atan2(wound[i - 1][0] - x, wound[i - 1][2] - z);
      const change = Math.atan2(point[0] - x, point[2] - z) - before;
      turned += Math.atan2(Math.sin(change), Math.cos(change));
    });
    expect(Math.abs(turned)).toBeGreaterThan(1.1 * Math.PI);
  });
});

// 整场演完要模拟一两分钟，电脑忙时会超过默认的 5 秒。
describe('湿檐旧王', () => {
  it('砍够 150 腕松开垂下来，4 秒后又抓回去；砍断就再也抓不住，断下的一截落到水里', () => {
    const [stage, king] = perform('king_idle');
    stage.run(2);
    cut(king, 'arm_l3', 160);
    stage.run(1.5);
    expect(king.vitals.limbs.state('arm_l3')).toBe('loose');
    expect(arm(king, 'arm_l3').hand.strength).toBe(0);
    stage.run(5);
    expect(arm(king, 'arm_l3').hand.settled).toBe(true);

    const height = king.pose.worldPosition[king.pose.skeleton.indexOf('body')][1];
    cut(king, 'arm_l3');
    stage.run(4);
    expect(king.vitals.limbs.state('arm_l3')).toBe('severed');
    const fallen = king.appendages.severed.get('arm_l3')!.strand.points;
    expect(Math.max(...fallen.map(([, y]) => y))).toBeLessThan(1.6);
    // 少了一条，身子往断的那侧坠。
    const [x, y] = king.pose.worldPosition[king.pose.skeleton.indexOf('body')];
    expect(height - y).toBeGreaterThan(0.35);
    expect(x).toBeGreaterThan(0.15);
    expect(king.vitals.fraction).toBe(1);
  });

  it('断口先涌一秒血，再慢慢滴完，别的断口不喷', () => {
    const stage = new Stage({ scene: SCENES.arch, hunter: [0, 0, 9], still: true });
    const king = stage.spawn(KING);
    stage.run(1);
    const bleeding = (id: string): number => king.emitters.get(`stump_${id}`) ?? 0;
    expect(bleeding('r4')).toBe(0);
    cut(king, 'arm_r4');
    stage.run(1.3);
    expect(bleeding('r4')).toBe(1);
    stage.run(4);
    expect(bleeding('r4')).toBeGreaterThan(0.05);
    expect(bleeding('r4')).toBeLessThan(0.4);
    stage.run(8);
    expect(bleeding('r4')).toBe(0);
    for (const id of ['l3', 'r3', 'l4']) expect(bleeding(id), id).toBe(0);
  });

  it('腕背披着铁皮，腕腹是肉；攻击腕的梢没有铁皮', () => {
    const [stage, king] = perform('king_idle');
    stage.run(2);
    const strike = (id: string, toward: number): number => {
      const bone = king.pose.skeleton.indexOf(id);
      const back = rotate([0, 1, 0], king.pose.worldRotation[bone]);
      const surface = vec3.addScaled(king.pose.worldPosition[bone], back, 0.2 * toward);
      const direction = vec3.scale(back, -toward);
      const hit = { position: surface, direction, damage: 10, impact: 0, kind: 'slash' };
      const { damage, plated } = king.receive(hit);
      expect(plated, id).toBe(damage < 10);
      return damage;
    };
    for (const id of ['arm_l1_05', 'arm_r2_08', 'arm_l3_06', 'arm_r4_10']) {
      expect(strike(id, 1), `${id} 背面`).toBeCloseTo(4);
      expect(strike(id, -1), `${id} 腹面`).toBeCloseTo(10);
    }
    expect(strike('arm_l1_15', 1)).toBeCloseTo(10);
    expect(strike('arm_r2_14', 1)).toBeCloseTo(10);
  });

  it('换手、松手时荡到石头跟前会提前拐，不冲进去', () => {
    for (const [show, from, seconds] of [
      ['king_ink', 'hang_2', 9],
      // 游戏里拽下来接的是摔落，演完回待机那段不会有。
      ['king_drag', 'hang_2', 6],
      ['king_grab_l', 'hang', 5],
      ['king_death', 'hang_2', 8],
    ] as const) {
      const stage = new Stage({ scene: SCENES.arch, hunter: [0.6, 0, 5], still: true });
      const king = stage.spawn(KING, { showcase: { show, rest: 1, from } });
      stage.run(1);
      let deepest = 0;
      stage.run(seconds - 1, () => {
        for (const { strand } of king.appendages.tentacles.values()) {
          for (const point of strand.points) {
            const free = [...point];
            SCENES.arch.walls!.forEach((wall) => wall.clear(free, 0));
            deepest = Math.max(deepest, vec3.distance(point, free));
          }
        }
      });
      // 梢扫过去蹭一下看不出来，整节进去就看得出来了。
      expect(deepest, show).toBeLessThan(0.3);
    }
  });

  it('断腕撞上桥墩会弹开，再滑下去，不插进石头', () => {
    const [stage, king] = perform('king_sweep_l');
    // 扫到一半，腕正往墩子那边甩。
    stage.run(3.15);
    cut(king, 'arm_l3');
    stage.run(0.85);
    const pier = SCENES.arch.solids[1];
    let deepest = 0;
    let turned = 0;
    let last: Vec3[] | undefined;
    const middles: number[] = [];
    stage.run(4, () => {
      const { points } = king.appendages.severed.get('arm_l3')!.strand;
      const links = points.slice(1).map((point, i) => vec3.normalize(vec3.sub(point, points[i])));
      links.forEach((link, i) => {
        if (last) turned = Math.max(turned, Math.acos(Math.min(1, vec3.dot(link, last[i]))));
      });
      last = links;
      middles.push(points.reduce((sum, [x]) => sum + x, 0) / points.length);
      for (const [x, , z] of points) {
        if (z > pier.min[2] && z < pier.max[2]) deepest = Math.max(deepest, x - pier.min[0]);
      }
    });
    expect(deepest).toBeLessThan(0.3);
    // 碰到墩子以后往拱里退开。
    expect(middles[0] - Math.min(...middles)).toBeGreaterThan(0.25);
    // 砍的时刻差一点，撞上那一下就在 14 到 20 度之间变；再大就是一下折过去了。
    expect((turned * 180) / Math.PI).toBeLessThan(22);
    const { points, lengths } = king.appendages.severed.get('arm_l3')!.strand;
    expect(Math.max(...points.map(([, y]) => y))).toBeLessThan(1.6);
    // 躺下时还蜷着，不是一根直棍。
    const length = lengths.reduce((sum, value) => sum + value, 0);
    expect(vec3.distance(points[0], points.at(-1)!)).toBeLessThan(length * 0.92);
  });

  it('断两条才拽得动，拽下来，淋雨才露出神经冠，雨停后爬回去', () => {
    const stage = new Stage({ scene: SCENES.arch, hunter: [0, 0, 7], still: true, weather: 20 });
    const king = stage.spawn(KING);
    const seen: string[] = [];
    let exposedAt = 0;
    const body = king.pose.skeleton.indexOf('body');
    let [lowest, rebound] = [Infinity, 0];
    stage.run(90, (events) => {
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
    });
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

  it('砸桩后腕卡住两秒，抡它，同侧撑着拱的先松手再断', () => {
    const [stage, king] = perform('king_pound_l');
    const at = new Map<string, number>();
    stage.run(6, (events) => {
      for (const event of events) if (event.type === 'signal') at.set(event.name, stage.time);
      if (at.has('stuck') || !events.some((event) => event.type === 'signal' && event.name === 'impact'))
        return;
      cut(king, 'arm_l1', 160);
      expect(king.vitals.limbs.state('arm_l3')).toBe('loose');
      cut(king, 'arm_l1', 160);
      expect(king.vitals.limbs.state('arm_l3')).toBe('tearing');
    });
    expect(at.get('unstick')! - at.get('stuck')!).toBeCloseTo(2, 1);
    expect(king.vitals.limbs.state('arm_l3')).toBe('severed');
    // 外面也收得到，断之前先绷 0.8 秒
    expect(at.get('severed:arm_l3')! - at.get('tearing:arm_l3')!).toBeCloseTo(0.8, 1);
    expect(king.vitals.fraction).toBe(1);
  });

  it('从侧面拽下来，落地时脸朝着人；露冠撑起来，底下站得进人；十八秒后才走', () => {
    const stage = new Stage({ scene: SCENES.arch, hunter: [6, 0, 14], still: true, weather: 45 });
    const king = stage.spawn(KING);
    stage.run(9, () => king.stateName === 'asleep' && king.notify('hit'));
    for (const id of ['arm_l3', 'arm_r3']) cut(king, id);
    stage.run(4);
    king.notify('dragged');
    let exposed = 0;
    const at = (bone: string): Vec3 => king.pose.worldPosition[king.pose.skeleton.indexOf(bone)];
    stage.run(36, (events) => {
      if (events.some((event) => event.type === 'state' && event.to === 'grounded')) {
        const aim = vec3.sub(stage.hunter!.position as Vec3, king.mover.position);
        expect(Math.abs(Math.atan2(aim[0], aim[2]) - king.mover.yaw)).toBeLessThan(0.3);
      }
      if (king.stateName !== 'exposed') return;
      exposed += FIXED_STEP;
      if (exposed < 2) return;
      const [, height] = at('nerve');
      expect(height).toBeGreaterThan(1.5);
      expect(height).toBeLessThan(2.3);
      expect(at('crown')[1]).toBeGreaterThan(2.3);
    });
    expect(exposed).toBeCloseTo(18, 0);
    expect(king.stateName).toMatch(/retreat|hang_2|hide/);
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

function correlation(a: readonly number[], b: readonly number[]): number {
  const mean = (values: readonly number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length;
  const [ma, mb] = [mean(a), mean(b)];
  const sum = (f: (i: number) => number): number => a.reduce((total, _, i) => total + f(i), 0);
  const spread = Math.sqrt(sum((i) => (a[i] - ma) ** 2) * sum((i) => (b[i] - mb) ** 2));
  return sum((i) => (a[i] - ma) * (b[i] - mb)) / spread;
}
