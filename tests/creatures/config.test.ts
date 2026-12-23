import { describe, expect, it } from 'vitest';
import { behaviorSchema } from '../../src/plugins/creatures/behavior/behaviorSchema.ts';
import { compileCondition } from '../../src/plugins/creatures/behavior/conditions.ts';
import { compileMotions } from '../../src/plugins/creatures/motion/motion.ts';
import { motionsSchema } from '../../src/plugins/creatures/motion/motionSchema.ts';
import { Track } from '../../src/plugins/creatures/motion/track.ts';
import { mirrorName } from '../../src/plugins/creatures/rig/mirror.ts';
import { Stage } from '../../tools/creatures/stage.ts';

const { rig, motions } = new Stage().definition('kettle_crab');
const compile = (motion: object): unknown => compileMotions(motionsSchema.parse({ test: motion }), rig);

describe('写错配置当场说清哪里错', () => {
  it.each([
    [{ duration: 1, keys: [{ at: 0, pose: { 'shel.open': 5 } }] }, /test.*shel\.open/],
    [{ duration: 1, keys: [{ at: 0.2, pose: { 'shell.open': 50 } }] }, /0\.2 秒.*shell\.open.*50.*0 到 35/],
    [{ duration: 1, keys: [{ at: 2, pose: { 'shell.open': 5 } }] }, /超出了时长/],
  ])('动作 %#', (motion, message) => {
    expect(() => compile(motion)).toThrow(message);
  });

  it('条件名和参数', () => {
    expect(() => compileCondition({ distence: { max: 3 } })).toThrow(/distence.*distance/);
    expect(() => compileCondition({ distance: { maximum: 3 } })).toThrow(/distance 的参数有问题/);
    expect(() => compileCondition({ any: [{ not: { ready: 'pinch' } }] })).not.toThrow();
  });

  it('一个状态写了两件事', () => {
    const state = { posture: 'x', do: { face: {}, approach: {} } };
    expect(behaviorSchema.safeParse({ initial: 'a', states: { a: state } }).success).toBe(false);
  });
});

describe('左右镜像', () => {
  it('名字互换，中间的部件不动', () => {
    expect(mirrorName('leg_l1_femur')).toBe('leg_r1_femur');
    expect(mirrorName('claw_r.lift')).toBe('claw_l.lift');
    expect(mirrorName('leg_l*.grip')).toBe('leg_r*.grip');
    expect(mirrorName('shell.lift')).toBe('shell.lift');
  });

  it('左冲镜像成右冲：横移和侧倾反号，前后和高低不变', () => {
    const sample = (motion: string, channel: string): number =>
      motions.get(motion)!.tracks.get(rig.channels.indexOf(channel))!.sample(1.5, 0);
    for (const channel of ['root.side', 'body.x', 'body.roll']) {
      expect(sample('crab_charge_r', channel)).toBeCloseTo(-sample('crab_charge_l', channel), 9);
    }
    expect(sample('crab_charge_r', 'body.y')).toBeCloseTo(sample('crab_charge_l', 'body.y'), 9);
    expect(sample('crab_charge_r', 'claw_r.swing')).toBeCloseTo(sample('crab_charge_l', 'claw_l.swing'), 9);
  });
});

describe('关键帧曲线', () => {
  const track = new Track([
    { time: 0, value: 10, weight: 0, ease: 'auto' },
    { time: 1, value: 10, weight: 1, ease: 'auto' },
    { time: 2, value: 30, weight: 1, ease: 'auto' },
    { time: 3, value: 40, weight: 1, ease: 'auto' },
    { time: 4, value: 40, weight: 0, ease: 'auto' },
  ]);

  it('首尾接回站姿，经过每个关键姿态，不冲过头', () => {
    expect(track.sample(0, -5)).toBe(-5);
    expect(track.sample(4, -5)).toBe(-5);
    expect(track.sample(2, -5)).toBeCloseTo(30, 9);
    for (let time = 1; time <= 3; time += 0.05) {
      expect(track.sample(time, 0)).toBeGreaterThanOrEqual(10 - 1e-9);
      expect(track.sample(time, 0)).toBeLessThanOrEqual(40 + 1e-9);
    }
  });

  it('经过中间姿态时不停顿', () => {
    const speed = (track.sample(2.01, 0) - track.sample(1.99, 0)) / 0.02;
    expect(speed).toBeGreaterThan(5);
  });
});
