import { mat4, vec4 } from 'wgpu-matrix';
import { describe, expect, it } from 'vitest';
import { lookAt, perspective } from '../../src/engine/render/view.ts';
import {
  rainDirection,
  SHELTER_EXTENT,
  shelterCamera,
} from '../../src/plugins/water-rain/rain/shelterCamera.ts';
import { mirrorCamera } from '../../src/plugins/water-rain/water/mirrorCamera.ts';

type Point = [number, number, number];

const position: Point = [2, 2.1, 15];
const camera = {
  position,
  view: lookAt(position, [-1.2, 3.55, -16]),
  projection: perspective((36 * Math.PI) / 180, 16 / 9, 0.05),
};
const project = (viewProjection: Float32Array, [x, y, z]: Point): number[] => {
  const [cx, cy, cz, cw] = vec4.transformMat4([x, y, z, 1], viewProjection);
  return [cx / cw, cy / cw, cz / cw, cw];
};

describe('镜像相机', () => {
  const mirror = mirrorCamera(camera, 0);
  const mirrored = mat4.multiply(mirror.projection, mirror.view) as Float32Array;
  const main = mat4.multiply(camera.projection, camera.view) as Float32Array;

  it('水面上的点在两台相机里重合，只是上下相反', () => {
    for (const point of [
      [0, 0, 0],
      [-6, 0, -10],
      [4, 0, -40],
    ] as Point[]) {
      const [x, y] = project(main, point);
      const [mx, my] = project(mirrored, point);
      expect(mx).toBeCloseTo(x, 4);
      expect(my).toBeCloseTo(-y, 4);
    }
  });

  it('看到的正是物体在水里的倒影', () => {
    const [x, y] = project(main, [-8, -4.6, -16]);
    const [mx, my] = project(mirrored, [-8, 4.6, -16]);
    expect([mx, -my].map((v) => v.toFixed(3))).toEqual([x, y].map((v) => v.toFixed(3)));
  });

  it('水面正好是近平面，水下被裁掉，水上直到远处都保留', () => {
    expect(project(mirrored, [0, 0, -5])[2]).toBeCloseTo(1, 4);
    expect(project(mirrored, [0, -0.2, -5])[2]).toBeGreaterThan(1);
    for (const point of [
      [0, 0.5, -5],
      [-20, 9, -62],
      [30, 14, -300],
    ] as Point[]) {
      const depth = project(mirrored, point)[2];
      expect(depth).toBeGreaterThan(0);
      expect(depth).toBeLessThan(1);
    }
  });

  it('留余量时画面边上的倒影缩进来，水面以下照样裁掉', () => {
    const wide = mirrorCamera(camera, 0, 0.1);
    const widened = mat4.multiply(wide.projection, wide.view) as Float32Array;
    const [x, y] = project(mirrored, [-6, 3, -10]);
    const [wx, wy, wz] = project(widened, [-6, 3, -10]);
    expect([wx * 1.1, wy * 1.1].map((v) => v.toFixed(3))).toEqual([x, y].map((v) => v.toFixed(3)));
    expect(wz).toBeGreaterThan(0);
    expect(project(widened, [0, 0, -5])[2]).toBeCloseTo(1, 4);
  });

  it('涨水后水线和倒影跟着抬高', () => {
    const { projection, view } = mirrorCamera(camera, 0.15);
    const raised = mat4.multiply(projection, view) as Float32Array;
    expect(project(raised, [0, 0.15, -5])[2]).toBeCloseTo(1, 4);
    expect(project(raised, [0, 0.05, -5])[2]).toBeGreaterThan(1);
    const [x, y] = project(main, [-8, 0.3 - 4.6, -16]);
    const [mx, my] = project(raised, [-8, 4.6, -16]);
    expect([mx, -my].map((v) => v.toFixed(3))).toEqual([x, y].map((v) => v.toFixed(3)));
  });

  it('仍是正常手性，剔除方向不用改', () => {
    expect(mat4.determinant(mirror.view)).toBeCloseTo(1, 4);
  });
});

describe('挡雨相机', () => {
  const direction = rainDirection([3, 0, 0], 9);
  const shelter = shelterCamera([10, 2, -17], direction);
  const viewProjection = mat4.multiply(shelter.projection, shelter.view) as Float32Array;

  it('顺着风斜着落', () => {
    expect(Math.hypot(...direction)).toBeCloseTo(1, 6);
    expect(direction[0] / -direction[1]).toBeCloseTo(1 / 3, 5);
  });

  it('同一滴雨的路径投到同一个纹素，高处的深度更大', () => {
    const above: Point = [10 - direction[0] * 5, -direction[1] * 5, -20];
    const [ax, ay, az] = project(viewProjection, above);
    const [bx, by, bz] = project(viewProjection, [10, 0, -20]);
    expect(ax).toBeCloseTo(bx, 5);
    expect(ay).toBeCloseTo(by, 5);
    expect(az).toBeGreaterThan(bz);
    expect(bz).toBeGreaterThan(0);
  });

  it('相机小范围走动时窗口不挪', () => {
    expect(shelterCamera([10.5, 2, -16.5], direction).view).toEqual(shelter.view);
    expect(SHELTER_EXTENT).toBeGreaterThan(90);
  });
});
