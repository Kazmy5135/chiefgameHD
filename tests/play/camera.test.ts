import { describe, expect, it } from 'vitest';
import { isInTheWay } from '../../src/engine/render/view.ts';
import { type Bulk, ShoulderCamera } from '../../src/play/camera/shoulderCamera.ts';
import { PITCH_RANGE } from '../../src/play/index.ts';
import type { Terrain } from '../../src/play/scene/terrain.ts';
import { PlayBench } from '../../tools/play/bench.ts';

const DT = 1 / 60;
const NOTHING: Bulk = { clearShare: () => 1 };
const flat = {
  clearShare: () => 1,
  groundAt: () => ({ height: 0, surface: 'wood' }),
  levels: { hasWater: false },
} as unknown as Terrain;

function follow(camera: ShoulderCamera, seconds: number, pitch = 0): number[] {
  const subject = { feet: [0, 0, 0], yaw: 0, pitch, isRunning: false, isLaden: false } as const;
  let position: readonly number[] = [];
  for (let i = 0; i < seconds / DT; i++) position = camera.update(subject, DT).position;
  return [...position];
}

describe('越肩镜头', () => {
  it('抬头到顶，镜头不掉到脚底，弯着腰的人头也还在画面里', () => {
    const camera = new ShoulderCamera(flat, NOTHING);
    const [, height, z] = follow(camera, 1, PITCH_RANGE[1]);
    expect(height).toBeGreaterThan(0.35);
    const upToHead = Math.atan2(1.2 - height, -z);
    const halfView = (68 / 2) * (Math.PI / 180);
    expect(PITCH_RANGE[1] - upToHead).toBeLessThan(halfView);
  });

  it('大家伙挤过来，很快拉近；走开以后慢慢退回去，一步不跳', () => {
    let share = 1;
    const camera = new ShoulderCamera(flat, { clearShare: () => share });
    const far = follow(camera, 1)[2];
    share = 0.4;
    const first = follow(camera, DT)[2];
    expect(Math.abs(first - far)).toBeLessThan(0.5);
    const near = follow(camera, 0.3)[2];
    expect(near).toBeGreaterThan(far * 0.45);
    share = 1;
    expect(follow(camera, 0.3)[2]).toBeGreaterThan(far * 0.85);
    expect(follow(camera, 2)[2]).toBeCloseTo(far, 1);
  });

  it('柱子不拉近镜头，墙会', () => {
    const { terrain } = new PlayBench({ creatures: () => false }).session;
    // 穹顶的一条腿在 (0, -14)，0.6 米粗；三号桥墩在 (-10, -62)
    expect(terrain.clearShare([-2, 1.6, -14], [2, 1.6, -14], 0.25)).toBe(1);
    expect(terrain.clearShare([-10, 1.6, -54], [-10, 1.6, -62], 0.25)).toBeLessThan(0.7);
  });

  it('贴着穹顶的炉筒站，往哪看镜头都不穿到炉筒另一边去', () => {
    const { terrain } = new PlayBench({ creatures: () => false }).session;
    const hidden: string[] = [];
    let seen = 0;
    for (let x = -10; x <= -3; x += 0.25) {
      for (let z = -24; z <= -16; z += 0.25) {
        const ground = terrain.groundAt([x, 0.6, z]);
        if (!ground || terrain.isBlocked([x, ground.height, z], 0.35)) continue;
        for (let yaw = 0; yaw < 2 * Math.PI; yaw += Math.PI / 6) {
          const feet = [x, ground.height, z] as const;
          const camera = new ShoulderCamera(terrain, NOTHING);
          const { position } = camera.update({ feet, yaw, pitch: 0, isRunning: false, isLaden: false }, DT);
          seen++;
          if (terrain.clearShare([x, ground.height + 1.62, z], position, 0) < 1)
            hidden.push(`${x},${z},${yaw}`);
        }
      }
    }
    expect(seen).toBeGreaterThan(1000);
    expect(hidden).toEqual([]);
  });

  it('背靠着墙，人的后脑还在画面里，站着不动镜头也不来回跳', () => {
    const { terrain } = new PlayBench({ creatures: () => false }).session;
    // 炉筒边两处、三号桥墩、闸门棚，都是背后就是墙
    const spots = [
      [-8.5, -20, Math.PI],
      [-11.5, -14, 1.5 * Math.PI],
      [3.6, -53.6, Math.PI],
      [3, 23.5, Math.PI],
    ];
    for (const [x, z, yaw] of spots) {
      const feet = [x, terrain.groundAt([x, 0.6, z])!.height, z] as const;
      const subject = { feet, yaw, pitch: 0, isRunning: false, isLaden: false };
      const camera = new ShoulderCamera(terrain, NOTHING);
      for (let i = 0; i < 60; i++) camera.update(subject, DT);
      const { position, target, fovY } = camera.update(subject, DT);
      const forward = [target[0] - position[0], target[2] - position[2]];
      const toHead = [x - position[0], z - position[2]];
      const ahead = toHead[0] * forward[0] + toHead[1] * forward[1];
      const aside = Math.abs(toHead[0] * forward[1] - toHead[1] * forward[0]);
      const halfWidth = Math.tan((fovY * Math.PI) / 360) * (16 / 9);
      expect(ahead).toBeGreaterThan(0);
      expect(aside / ahead).toBeLessThan(halfWidth);
      for (let i = 0; i < 30; i++) {
        const next = camera.update(subject, DT).position;
        expect(Math.hypot(...next.map((value, axis) => value - position[axis]))).toBeLessThan(0.02);
      }
    }
  });
});

describe('透掉挡在人前面的东西', () => {
  const view = { position: [0, 1, 0], focus: { position: [0, 1, 4], radius: 0.7 } } as unknown as Parameters<
    typeof isInTheWay
  >[0];
  const at = (x: number, z: number, radius: number): boolean =>
    isInTheWay(view, Float32Array.of(x, 1, z, radius), 0);

  it('只挑碰到镜头和人之间那条道的', () => {
    expect(at(0, 2, 0.2)).toBe(true);
    expect(at(1.5, 2, 1)).toBe(true);
    expect(at(1.5, 2, 0.5)).toBe(false);
    expect(at(0, 7, 1)).toBe(false);
    expect(isInTheWay({ ...view, focus: undefined }, Float32Array.of(0, 1, 2, 1), 0)).toBe(false);
  });
});
