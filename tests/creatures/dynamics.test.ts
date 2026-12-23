import { describe, expect, it } from 'vitest';
import { FIXED_STEP, Random } from '#engine';
import { Inertializer } from '../../src/plugins/creatures/dynamics/inertializer.ts';
import { SpringBank } from '../../src/plugins/creatures/dynamics/springBank.ts';
import { quat, vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { bounce, pushOut } from '../../src/plugins/creatures/modules/collide.ts';
import { SpringChain } from '../../src/plugins/creatures/modules/springChain.ts';
import { Pose } from '../../src/plugins/creatures/rig/pose.ts';
import { Skeleton } from '../../src/plugins/creatures/rig/skeleton.ts';

describe('弹簧', () => {
  const settle = (frequency: number, damping: number, response: number, goal: number): number[] => {
    const bank = new SpringBank([{ frequency, damping, response }], [0], [1]);
    return Array.from({ length: 240 }, () => {
      bank.update([goal], FIXED_STEP);
      return bank.value[0];
    });
  };

  it.each([
    [30, 1, 2],
    [30, 0.3, 0],
    [8, 0.5, 1],
    [2, 0.4, 0],
    [120, 0.2, 3],
  ])('频率 %f 阻尼 %f 起步 %f：从极限出发也能到目标', (frequency, damping, response) => {
    expect(settle(frequency, damping, response, 1).at(-1)).toBeCloseTo(1, 2);
    const bank = new SpringBank([{ frequency, damping, response }], [0], [1]);
    const values = [1, 0, 1, 0, 0.5].map((goal) => {
      for (let i = 0; i < 240; i++) bank.update([goal], FIXED_STEP);
      return bank.value[0];
    });
    [1, 0, 1, 0, 0.5].forEach((goal, i) => expect(values[i]).toBeCloseTo(goal, 1));
  });

  it('阻尼不足时过冲，但不越过范围', () => {
    const values = settle(3, 0.3, 0, 0.6);
    expect(Math.max(...values)).toBeGreaterThan(0.65);
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
  });
});

describe('惯性化混合', () => {
  it('切换瞬间位置和速度都不跳，时间到了准确落在新动作上', () => {
    const blender = new Inertializer(1);
    const before = (time: number): number => Math.sin(time * 4) * 20;
    const output: number[] = [];
    for (let i = 0; i < 60; i++) {
      const value = Float64Array.of(before(i * FIXED_STEP));
      blender.update(value, FIXED_STEP);
      output.push(value[0]);
    }
    blender.trigger(0.3);
    for (let i = 0; i < 30; i++) {
      const value = Float64Array.of(45);
      blender.update(value, FIXED_STEP);
      output.push(value[0]);
    }
    const velocity = output.slice(1).map((value, i) => (value - output[i]) / FIXED_STEP);
    const change = velocity.slice(1).map((value, i) => Math.abs(value - velocity[i]));
    // 硬切会在一步里跳 60 度以上，也就是每秒 3600 度的速度突变。
    expect(Math.max(...change)).toBeLessThan(120);
    expect(output.at(-1)).toBe(45);
  });
});

describe('弹簧链', () => {
  const LINKS = 10;
  const nodes = Array.from({ length: LINKS + 1 }, (_, i) => ({
    name: i === LINKS ? 'tip' : `link_${i}`,
    parent: i - 1,
    translation: i === 0 ? [0, 3, 0] : [0, -0.25, 0],
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
    primitives: [],
  }));
  const skeleton = new Skeleton({ name: 'chain', nodes });
  const create = (maxBend: number): SpringChain =>
    new SpringChain(skeleton, {
      bones: nodes.slice(0, LINKS).map(({ name }) => name),
      tip: 'tip',
      maxBend,
      stiffness: 0.8,
      damping: 1.5,
      gravity: 9.8,
    });

  const checkLinks = (pose: Pose, maxBend: number): void => {
    for (let i = 1; i <= LINKS; i++) {
      const length = vec3.distance(pose.worldPosition[i], pose.worldPosition[i - 1]);
      expect(length).toBeCloseTo(0.25, 6);
      const bend = (2 * Math.acos(Math.min(1, Math.abs(pose.rotation[i - 1][3]))) * 180) / Math.PI;
      expect(bend).toBeLessThanOrEqual(maxBend + 1e-3);
    }
  };

  it('乱甩时每节长度不变、弯曲不超上限，停下后回到原形', () => {
    const chain = create(18);
    const pose = new Pose(skeleton);
    const random = new Random(3);
    chain.reset(pose);
    let swing = 0;
    for (let i = 0; i < 600; i++) {
      if (i < 240) {
        pose.originPosition[0] += random.range(-0.12, 0.12);
        pose.originRotation.splice(0, 4, ...quat.fromAxisAngle([0, 0, 1], Math.sin(i * 0.2) * 0.4));
      } else {
        quat.identity(pose.originRotation);
      }
      pose.resetLocal();
      pose.updateWorld();
      chain.update(pose, undefined, FIXED_STEP);
      checkLinks(pose, 18);
      swing = Math.max(swing, Math.abs(pose.worldPosition[LINKS][0] - pose.worldPosition[0][0]));
    }
    expect(swing).toBeGreaterThan(0.3);
    expect(pose.worldPosition[LINKS][0]).toBeCloseTo(pose.worldPosition[0][0], 2);
  });

  it('末端能伸去够目标', () => {
    const chain = create(30);
    const pose = new Pose(skeleton);
    chain.reset(pose);
    const target = [1.2, 1.4, 0.5];
    for (let i = 0; i < 240; i++) {
      pose.resetLocal();
      pose.updateWorld();
      chain.update(pose, { target, weight: 1 }, FIXED_STEP);
      checkLinks(pose, 30);
    }
    expect(vec3.distance(pose.worldPosition[LINKS], target)).toBeLessThan(0.05);
  });
});

describe('撞墙', () => {
  const box = { min: [-1, 0, -3], max: [1, 4, 3] };

  it('从最近的一面推出来，留出自己的粗细', () => {
    const point = [0.9, 2, 0];
    expect(pushOut(point, 0.2, box)?.normal).toEqual([1, 0, 0]);
    expect(point[0]).toBeCloseTo(1.2);
    expect(pushOut([1.3, 2, 0], 0.2, box)).toBeUndefined();
  });

  it('转过角度的盒子，朝外的方向跟着转', () => {
    const point = [0, 2, -0.9];
    const bump = pushOut(point, 0.2, { ...box, yaw: Math.PI / 2 })!;
    expect(bump.normal[2]).toBeCloseTo(-1);
    expect(point[2]).toBeCloseTo(-1.2);
  });

  it('往墙里的速度弹回来一点，沿着墙的接着滑', () => {
    const travel = [-0.1, -0.2, 0];
    bounce(travel, { normal: [1, 0, 0], depth: 0 });
    expect(travel[0]).toBeGreaterThan(0.02);
    expect(travel[0]).toBeLessThan(0.05);
    expect(travel[1]).toBeCloseTo(-0.194);
  });
});
