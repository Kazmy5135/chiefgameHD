import { describe, expect, it } from 'vitest';
import { Nudge, type Situation } from '../../src/play/flow/nudge.ts';

const still: Situation = {
  objective: 'break_legs',
  progress: '0',
  position: [0, 0, 0],
  waypoint: [20, 0, 0],
  isWaiting: false,
};

/** 一秒一步，走 seconds 秒，返回提醒了几次。 */
function count(
  nudge: Nudge,
  seconds: number,
  at: (second: number) => Partial<Situation> = () => ({}),
): number {
  let reminders = 0;
  for (let second = 0; second < seconds; second++)
    if (nudge.update({ ...still, ...at(second) }, 1)) reminders++;
  return reminders;
}

const create = (): Nudge => new Nudge({ seconds: 30, closer: 4 });

describe('卡住了再提醒', () => {
  it('一直没进展，每三十秒说一次', () => {
    expect(count(create(), 29)).toBe(0);
    expect(count(create(), 65)).toBe(2);
  });

  it('换了目标、做成一步、走近了，都重新数', () => {
    expect(count(create(), 50, (s) => ({ objective: s < 25 ? 'break_legs' : 'hook_king' }))).toBe(0);
    expect(count(create(), 50, (s) => ({ progress: s < 25 ? '0' : '1' }))).toBe(0);
    expect(count(create(), 50, (s) => ({ position: [s < 25 ? 0 : 6, 0, 0] }))).toBe(0);
  });

  it('来回兜圈子不算走近', () => {
    expect(count(create(), 65, (s) => ({ position: [s % 10 < 5 ? 0 : 6, 0, 0] }))).toBe(2);
  });

  it('在屋檐下等雨的时候不催', () => {
    expect(count(create(), 65, () => ({ isWaiting: true }))).toBe(0);
  });
});
