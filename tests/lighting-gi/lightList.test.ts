import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { preprocess } from '../../src/engine/gpu/preprocess.ts';
import { reflect } from '../../src/engine/gpu/reflect.ts';
import { packLights } from '../../src/plugins/lighting-gi/trace/lightList.ts';
import type { TracedLight } from '../../src/plugins/lighting-gi/trace/traceSource.ts';

const PATH = 'engine/shaders/light_types.wgsl';
const layout = reflect(preprocess({ path: PATH }, () => readFileSync(`src/${PATH}`, 'utf8')).code).struct(
  'Light',
);

const lamp = (x: number): TracedLight => ({
  kind: 'spot',
  position: [x, 2, 3],
  direction: [0, -1, 0],
  intensity: [40, 20, 10],
  range: 12,
  cone: [0.3, 0.6],
});

/** 按引擎反射出来的偏移读一个字段。 */
function field(data: ArrayBuffer, index: number, name: string, count = 1): number[] {
  const { offset } = layout.fields.get(name)!;
  return [...new Float32Array(data, index * layout.size + offset, count)];
}

describe('全场的灯写成 WGSL 的 Light 数组', () => {
  test('每盏的大小和着色器一致；没有灯时也留一盏的位置，绑定才合法', () => {
    expect(packLights([]).byteLength).toBe(layout.size);
    expect(packLights([lamp(1)]).byteLength).toBe(layout.size);
    expect(packLights([lamp(1), lamp(2), lamp(3)]).byteLength).toBe(layout.size * 3);
  });

  test('第二盏起也对得上位置', () => {
    const data = packLights([lamp(1), lamp(7)]);
    expect(field(data, 1, 'position', 3)).toEqual([7, 2, 3]);
    expect(field(data, 1, 'range')).toEqual([12]);
    expect(field(data, 1, 'intensity', 3)).toEqual([40, 20, 10]);
    expect(field(data, 1, 'direction', 3)).toEqual([0, -1, 0]);
    expect(field(data, 1, 'specular')).toEqual([1]);
    const { offset } = layout.fields.get('shadowLayer')!;
    expect(new Int32Array(data)[(layout.size + offset) / 4]).toBe(-1);
  });
});
