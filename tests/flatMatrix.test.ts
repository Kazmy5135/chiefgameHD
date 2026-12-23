import { mat4, quat } from 'wgpu-matrix';
import { describe, expect, it } from 'vitest';
import { composeTransform, multiplyAffine } from '../src/engine/core/flatMatrix.ts';

const translation = new Float32Array([9, 9, 9, 1, -2, 3]);
const rotation = new Float32Array([0, 0, 0, 1, ...quat.fromEuler(0.4, -1.1, 2.3, 'xyz')]);
const scale = new Float32Array([1, 1, 1, 0.5, 2, 1.5]);

function reference(): Float32Array {
  const matrix = mat4.fromQuat(rotation.subarray(4, 8));
  mat4.scale(matrix, scale.subarray(3, 6), matrix);
  return mat4.setTranslation(matrix, translation.subarray(3, 6), matrix) as Float32Array;
}

function expectClose(actual: Float32Array, wanted: ArrayLike<number>): void {
  actual.forEach((value, i) => expect(value).toBeCloseTo(wanted[i], 5));
}

describe('平铺矩阵', () => {
  it('平移、旋转、缩放合出来和矩阵库一样', () => {
    const out = new Float32Array(32);
    composeTransform(translation, rotation, scale, 1, out, 16);
    expectClose(out.subarray(16), reference());
    expect([...out.subarray(0, 16)].every((value) => value === 0)).toBe(true);
  });

  it('相乘和矩阵库一样，可以写回第二个', () => {
    const a = mat4.translate(mat4.rotationX(0.7), [4, 5, 6]) as Float32Array;
    const b = reference();
    const wanted = mat4.multiply(a, b);
    multiplyAffine(a, 0, b, 0, b, 0);
    expectClose(b, wanted);
  });
});
