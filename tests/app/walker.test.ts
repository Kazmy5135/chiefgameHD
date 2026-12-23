import { describe, expect, it } from 'vitest';
import { directionOf, gazeBetween, turnGaze } from '../../src/app/view/gaze.ts';
import type { MoveIntent } from '../../src/app/view/input.ts';
import { Walker, type Terrain } from '../../src/app/view/walker.ts';

const STILL: MoveIntent = { right: 0, up: 0, forward: 0, isFast: false, turn: [0, 0], zoomBy: 1 };
const FORWARD: MoveIntent = { ...STILL, forward: 1 };

/** 一条沿 -Z 的栈道，宽 2.4，z = -10 处接一段低 0.62 的水下路，z = -20 处是墙。 */
const TERRAIN: Terrain = {
  groundAt: ([x, , z]) => (Math.abs(x) > 1.2 || z > 2 || z < -30 ? undefined : z > -10 ? 0.5 : -0.12),
  isSolid: ([, , z]) => z < -20,
  waterDepthAt: (y) => Math.max(-y, 0),
};

function walk(
  seconds: number,
  yaw: number,
  intent: MoveIntent,
  walker = new Walker(TERRAIN, [0, 0.5, 0]),
): Walker {
  for (let i = 0; i < seconds * 60; i++) walker.update(1 / 60, yaw, intent);
  return walker;
}

describe('第一人称走路', () => {
  it('朝 -Z 走，走 3 米每秒，跑 4.8', () => {
    expect(walk(2, 0, FORWARD).eye[2]).toBeCloseTo(-5.7, 0);
    expect(walk(2, 0, { ...FORWARD, isFast: true }).eye[2]).toBeCloseTo(-9.1, 0);
  });

  it('往边上走停在栈道沿上，斜着走就贴着边滑', () => {
    const [x, , z] = walk(3, Math.PI / 4, FORWARD).eye;
    expect(x).toBeGreaterThan(0.85);
    expect(x).toBeLessThan(0.96);
    expect(z).toBeLessThan(-4);
  });

  it('下得到水下路，人跟着低下去，也上得回来', () => {
    const walker = walk(6, 0, FORWARD);
    expect(walker.eye[1]).toBeCloseTo(-0.12 + 1.65, 1);
    walk(6, Math.PI, FORWARD, walker);
    expect(walker.eye[1]).toBeCloseTo(0.5 + 1.65, 1);
  });

  it('撞墙就停', () => {
    expect(walk(12, 0, FORWARD).eye[2]).toBeGreaterThan(-19.8);
  });
});

describe('视线', () => {
  it('方向和角度能互相换算', () => {
    const gaze = gazeBetween([1, 2, 3], [4, 3, -2]);
    const length = Math.hypot(3, 1, -5);
    directionOf(gaze).forEach((value, axis) => expect(value).toBeCloseTo([3, 1, -5][axis] / length));
  });

  it('抬头低头不会翻过去', () => {
    expect(turnGaze({ yaw: 0, pitch: 1 }, [0, 9]).pitch).toBeLessThan(Math.PI / 2);
  });
});
