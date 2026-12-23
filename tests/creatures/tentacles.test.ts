import { describe, expect, it } from 'vitest';
import { FIXED_STEP } from '#engine';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { type Vec3, vec3 } from '../../src/plugins/creatures/math/vector.ts';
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
const cut = (creature: Creature, id: string, damage = 900): void => {
  const bone = creature.pose.skeleton.indexOf(`${id}_06`);
  const position = creature.pose.worldPosition[bone];
  creature.receive({ position, direction: [0, 0, -1], damage, impact: 1, kind: 'slash' });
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
    const readers = [3, 8, 14].map((node) => bearings(() => node));
    const crossed: number[] = [];
    const fastest = [0, 0, 0];
    const before = [3, 8, 14].map((node) => [...arm(king, 'arm_l1').strand.points[node]]);
    stage.run(1.2, () => {
      const tentacle = arm(king, 'arm_l1');
      readers.forEach((read, i) => {
        if (read(tentacle) < 0.35) crossed[i] ??= stage.time;
        const point = tentacle.strand.points[[3, 8, 14][i]];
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
describe('湿檐旧王', { timeout: 20_000 }, () => {
  it('砍够 300 腕松开垂下来，4 秒后又抓回去；砍断就再也抓不住，断下的一截落到水里', () => {
    const [stage, king] = perform('king_idle');
    stage.run(2);
    cut(king, 'arm_l3', 320);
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

  it('断三条进二阶段，被拽下来，淋雨才露出神经冠，雨停后爬回去', () => {
    const stage = new Stage({ scene: SCENES.arch, hunter: [0, 0, 7], still: true, weather: 20 });
    const king = stage.spawn(KING);
    const seen: string[] = [];
    let exposedAt = 0;
    stage.run(90, (events) => {
      stage.hunter!.health = 100;
      for (const event of events) if (event.type === 'state') seen.push(event.to);
      const id = SUPPORTS[king.vitals.limbs.count('severed')];
      if (stage.time > 9 && king.vitals.limbs.count('severed') < 3) cut(king, id);
      if (king.stateName === 'hang_2' && stage.world.rainIn < 8 && !seen.includes('drag'))
        king.notify('dragged');
      if (king.stateName === 'exposed') exposedAt ||= stage.world.rain;
    });
    const order = ['wake', 'hang', 'severed', 'hang_2', 'drag', 'crash', 'soften', 'exposed', 'retreat'];
    const positions = order.map((state) => seen.indexOf(state));
    expect(positions).not.toContain(-1);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(seen.lastIndexOf('hang_2')).toBeGreaterThan(seen.indexOf('retreat'));
    expect(exposedAt).toBeGreaterThan(0.9);
    expect(king.vitals.fraction).toBeLessThan(1);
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
