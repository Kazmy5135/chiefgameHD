import { expect, it } from 'vitest';
import { FRONT_ORBIT, turnOrbit } from '../../src/app/view/orbit.ts';

it('往右拖，怪跟着手往右转：镜头绕到它的左边去', () => {
  expect(turnOrbit(FRONT_ORBIT, [0.5, 0], 1).yaw).toBeLessThan(FRONT_ORBIT.yaw);
});

it('镜头不会钻进地板，也不会翻过头顶', () => {
  expect(turnOrbit(FRONT_ORBIT, [0, 9], 1).pitch).toBeGreaterThan(0);
  expect(turnOrbit(FRONT_ORBIT, [0, -9], 1).pitch).toBeLessThan(90);
});

it('滚轮拉近拉远都有限度', () => {
  expect(turnOrbit(FRONT_ORBIT, [0, 0], 100).zoom).toBe(3);
  expect(turnOrbit(FRONT_ORBIT, [0, 0], 0.01).zoom).toBe(0.5);
});
