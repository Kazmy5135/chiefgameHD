import { describe, expect, it } from 'vitest';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { type Vec3, vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { SCENES } from '../../tools/creatures/scenes.ts';
import { Stage } from '../../tools/creatures/stage.ts';

const PIPE = 'pipe_worm';
const SEGMENTS = [
  ...[5, 4, 3, 2, 1].map((n) => `front_0${n}`),
  'middle',
  ...[1, 2, 3, 4, 5].map((n) => `back_0${n}`),
];

const at = ({ pose }: Creature, name: string): Vec3 => [...pose.worldPosition[pose.skeleton.indexOf(name)]];
const flat = ([x, , z]: Readonly<Vec3>): Vec3 => [x, 0, z];

function perform(
  show: string,
  options: { walk?: number; hunter?: [number, number, number] } = {},
): [Stage, Creature] {
  const stage = new Stage({ hunter: options.hunter ?? [0, 0, 4], still: true });
  return [stage, stage.spawn(PIPE, { showcase: { show, rest: 1, walk: options.walk } })];
}

function live(
  seed: number,
  weather: number,
  hunter: [number, number, number] = [0, 0, 3],
): [Stage, Creature] {
  const stage = new Stage({ scene: SCENES.flanges, hunter, seed, weather });
  return [stage, stage.spawn(PIPE)];
}

function until(stage: Stage, pipe: Creature, state: string, limit: number): void {
  const start = stage.time;
  while (pipe.stateName !== state && stage.time - start < limit) stage.step();
  expect(pipe.stateName).toBe(state);
}

describe('过路管', () => {
  it('后面每一节都从头走过的地方走过', () => {
    const [stage, pipe] = perform('pipe_run', { walk: 2.7 });
    const paths = new Map(SEGMENTS.map((name): [string, Vec3[]] => [name, []]));
    stage.run(4, () => {
      for (const [name, path] of paths) path.push(flat(at(pipe, name)));
    });
    const lead = paths.get('front_05')!;
    for (const name of ['front_02', 'middle', 'back_02', 'back_05']) {
      const recent = paths.get(name)!.slice(-40);
      const worst = Math.max(
        ...recent.map((point) => Math.min(...lead.map((other) => vec3.distance(point, other)))),
      );
      expect(worst, name).toBeLessThan(0.05);
    }
    // 走的是 S 形，不是一条直线。
    const side = lead.slice(-90).map(([x]) => x);
    expect(Math.max(...side) - Math.min(...side)).toBeGreaterThan(0.15);
  });

  it('换头不转身：身体留在原地，尾巴成了头，往回走', () => {
    const [stage, pipe] = perform('pipe_run', { walk: 2 });
    stage.run(2);
    const before = SEGMENTS.map((name) => at(pipe, name));
    const { yaw } = pipe.mover;
    pipe.reverse();
    stage.step();
    SEGMENTS.forEach((name, i) => expect(vec3.distance(at(pipe, name), before[i]), name).toBeLessThan(0.08));
    expect(Math.cos(pipe.mover.yaw - yaw)).toBeLessThan(-0.8);
    stage.run(1);
    const moved = vec3.sub(at(pipe, 'middle'), before[SEGMENTS.indexOf('middle')]);
    expect(moved[2]).toBeLessThan(-1);
  });

  it('掉头以后动作写的「前」是原来的尾巴', () => {
    const [stage, pipe] = perform('pipe_alert');
    stage.step();
    pipe.reverse();
    let front = 0;
    let back = 0;
    stage.run(1.8, () => {
      front = Math.max(front, at(pipe, 'front_tip')[1]);
      back = Math.max(back, at(pipe, 'back_tip')[1]);
    });
    expect(back).toBeGreaterThan(0.9);
    expect(front).toBeLessThan(0.4);
  });

  it('两头咬：真咬的是后嘴，从背上翻到前面', () => {
    const [stage, pipe] = perform('pipe_snap', { hunter: [0, 0, 1.1] });
    let highest = 0;
    const landed: string[] = [];
    stage.run(2.2, (events) => {
      highest = Math.max(highest, at(pipe, 'back_tip')[1]);
      for (const event of events) if (event.type === 'strike') landed.push(event.kind);
    });
    expect(highest).toBeGreaterThan(0.6);
    expect(landed).toEqual(['bite']);
  });

  it('缠住腿以后掉头，拖着人走', () => {
    const [stage, pipe] = live(1, 10);
    until(stage, pipe, 'drag', 20);
    const start = [...stage.hunter!.position];
    stage.run(2.5);
    expect(pipe.stateName).toBe('drag');
    expect(vec3.distance(flat(stage.hunter!.position), flat(start))).toBeGreaterThan(1.5);
    until(stage, pipe, 'let_go', 2);
    expect(pipe.held).toBeUndefined();
  });

  it('缠着腿拖的时候，每节弯不过 50 度，绕着人大半圈', () => {
    const [stage, pipe] = live(1, 10);
    until(stage, pipe, 'cinch', 20);
    const nodes = ['front_tip', ...SEGMENTS, 'back_tip'];
    const around: number[] = [];
    let sharpest = 0;
    stage.run(3, () => {
      if (pipe.stateName !== 'cinch' && pipe.stateName !== 'drag') return;
      // 管节的骨头在各自根上，去掉中间那节才是一串接头
      const joints = nodes.filter((name) => name !== 'middle').map((name) => at(pipe, name));
      const links = joints.slice(1).map((point, i) => vec3.normalize(vec3.sub(point, joints[i])));
      links.slice(1).forEach((link, i) => {
        sharpest = Math.max(sharpest, Math.acos(Math.min(1, vec3.dot(link, links[i]))));
      });
      const legs = flat(stage.hunter!.position as Vec3);
      const near = joints.map((point) => vec3.sub(flat(point), legs)).filter((to) => vec3.length(to) < 0.6);
      const turns = near.slice(1).map((to, i) => {
        const cross = vec3.cross(near[i], to)[1];
        return Math.atan2(cross, vec3.dot(near[i], to));
      });
      around.push(Math.abs(turns.reduce((sum, turn) => sum + turn, 0)));
    });
    expect((sharpest * 180) / Math.PI).toBeLessThan(50);
    around.sort((a, b) => a - b);
    expect((around[around.length >> 1] * 180) / Math.PI).toBeGreaterThan(170);
  });

  it('喷汽前肉圈从尾巴一圈圈鼓到嘴边', () => {
    const [stage, pipe] = perform('pipe_blast');
    const rings = [
      ...[5, 4, 3, 2, 1].map((n) => `back_gum_${n}.swell`),
      ...[1, 2, 3, 4, 5].map((n) => `front_gum_${n}.swell`),
    ].map((name) => pipe.definition.rig.channels.indexOf(name));
    const peak = rings.map(() => ({ value: 0, time: 0 }));
    stage.run(1);
    const start = stage.time;
    stage.run(1.1, () => {
      rings.forEach((channel, i) => {
        const value = pipe.values[channel];
        if (value > peak[i].value) peak[i] = { value, time: stage.time - start };
      });
    });
    for (const { value } of peak) expect(value).toBeGreaterThan(0.12);
    const times = peak.map(({ time }) => time);
    expect(times.at(-1)! - times[0]).toBeGreaterThan(0.2);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('钻进管口，从里面伸出来喷汽，一节节亮到嘴边', () => {
    const [stage, pipe] = live(4, 40);
    until(stage, pipe, 'blast', 40);
    const lit = new Map<string, number>();
    const kinds = new Set<string>();
    stage.run(2.5, (events) => {
      for (const [name] of pipe.emitters)
        if (name.endsWith('_glow')) lit.set(name, lit.get(name) ?? stage.time);
      for (const event of events) if (event.type === 'strike') kinds.add(event.kind);
    });
    const order = [...lit].sort((a, b) => a[1] - b[1]).map(([name]) => name);
    const [far, near] = pipe.appendages.spine!.flipped ? ['front', 'back'] : ['back', 'front'];
    expect(order[0]).toBe(`${far}_5_glow`);
    expect(order.at(-1)).toBe(`${near}_5_glow`);
    expect((lit.get(order.at(-1)!)! - lit.get(order[0])!) / 10).toBeCloseTo(0.08, 1);
    expect(kinds).toContain('scald');
  });

  it('冻住会绷成一条直棍', () => {
    const [stage, pipe] = live(1, 10);
    until(stage, pipe, 'circle', 40);
    pipe.receive({ position: at(pipe, 'middle'), direction: [1, 0, 0], damage: 1, impact: 1, kind: 'cryo' });
    until(stage, pipe, 'stiff', 0.5);
    stage.run(1.4);
    const [front, back, middle] = ['front_05', 'back_05', 'middle'].map((name) => at(pipe, name));
    const length = vec3.distance(front, back);
    expect(length).toBeGreaterThan(2.35);
    const along = vec3.normalize(vec3.sub(front, back));
    const offset = vec3.sub(middle, back);
    expect(vec3.length(vec3.cross(along, offset))).toBeLessThan(0.05);
  });

  it('死的时候从中间断开，两半各自再爬半米', () => {
    const [stage, dying] = perform('pipe_death');
    stage.run(1);
    const [front, back] = [at(dying, 'front_03'), at(dying, 'back_03')];
    stage.run(2.6);
    expect(at(dying, 'front_03')[2] - front[2]).toBeGreaterThan(0.35);
    expect(back[2] - at(dying, 'back_03')[2]).toBeGreaterThan(0.35);
    expect(vec3.distance(at(dying, 'front_01'), at(dying, 'middle'))).toBeGreaterThan(0.8);
  });
});
