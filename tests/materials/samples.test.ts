import { describe, expect, it } from 'vitest';
import { materialSample } from '../../src/plugins/materials/samples/index.ts';

const SHAPES = materialSample.params.shape.shape.options;

describe.each(SHAPES)('陈列样件 %s', (shape) => {
  const { primitives } = materialSample.build({ shape }).nodes[0];

  it('三角形朝外，法线是单位长', () => {
    for (const { positions, normals, indices } of primitives) {
      let flipped = 0;
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => [
          ...positions.subarray(indices[i + k] * 3, indices[i + k] * 3 + 3),
        ]);
        const [e, f] = [b, c].map((corner) => corner.map((value, k) => value - a[k]));
        const face = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
        if (Math.hypot(...face) < 1e-10) continue;
        const normal = normals.subarray(indices[i] * 3, indices[i] * 3 + 3);
        if (face[0] * normal[0] + face[1] * normal[1] + face[2] * normal[2] <= 0) flipped++;
      }
      expect(flipped).toBe(0);
      for (let i = 0; i < normals.length; i += 3) {
        expect(Math.hypot(...normals.subarray(i, i + 3))).toBeCloseTo(1, 4);
      }
    }
  });

  it('遮罩在 0 到 1 之间，没有一个顶点是全白', () => {
    for (const { colors } of primitives) {
      if (!colors) continue;
      for (let i = 0; i < colors.length; i += 4) {
        const masks = [...colors.subarray(i, i + 4)];
        expect(Math.min(...masks)).toBeGreaterThanOrEqual(0);
        expect(Math.max(...masks)).toBeLessThanOrEqual(1);
        expect(masks.every((mask) => mask > 0.98)).toBe(false);
      }
    }
  });
});

it('带棱角的件上，倒角算凸边，台身和台座相接处算凹缝', () => {
  const [plates] = materialSample.build({ shape: 'block' }).nodes[0].primitives;
  const curvature = plates.colors!.filter((_, i) => i % 4 === 0);
  expect(Math.max(...curvature)).toBeGreaterThan(0.95);
  expect(Math.min(...curvature)).toBeLessThan(0.1);
});
