import { describe, expect, it } from 'vitest';
import { layoutEntries } from '../src/engine/gpu/bindLayout.ts';
import { reflect } from '../src/engine/gpu/reflect.ts';
import { StructBuffer } from '../src/engine/gpu/structLayout.ts';

const SOURCE = /* wgsl */ `
const COUNT = 3;
struct Inner { a: f32, b: vec3f }
struct Params {
  scale: f32,
  direction: vec3f,
  flag: u32,
  size: vec2f,
  matrix: mat4x4<f32>,
  items: array<Inner, COUNT>,
}
@group(1) @binding(2) var<uniform> params: Params;
@group(1) @binding(0) var normals: texture_2d<f32>; // normals 只逐点读
@group(1) @binding(1) var color: texture_2d<f32>;
@group(1) @binding(3) var output: texture_storage_2d<rgba16float, write>;
@group(1) @binding(4) var<storage, read_write> data: array<u32>;
@group(1) @binding(5) var shadow: texture_depth_2d_array;
@compute @workgroup_size(8, COUNT) fn main() {
  let n = textureLoad(normals, vec2u(0), 0);
  let c = textureSampleLevel(color, s, vec2f(0), 0);
}`;

describe('reflect', () => {
  const reflection = reflect(SOURCE);

  it('按 WGSL 规则计算偏移', () => {
    const { fields, size } = reflection.struct('Params');
    const offsets = Object.fromEntries([...fields].map(([name, { offset }]) => [name, offset]));
    expect(offsets).toEqual({ scale: 0, direction: 16, flag: 28, size: 32, matrix: 48, items: 112 });
    expect(size).toBe(112 + 3 * 32);
  });

  it('读出入口和工作组大小', () => {
    expect(reflection.entries.get('main')).toEqual({ stage: 'compute', workgroupSize: [8, 3, 1] });
  });

  it('翻译成绑定布局，区分只读取和会采样的贴图', () => {
    expect(layoutEntries(reflection.bindings, 1, true)).toEqual([
      { binding: 0, visibility: 4, texture: { sampleType: 'unfilterable-float', viewDimension: '2d' } },
      { binding: 1, visibility: 4, texture: { sampleType: 'float', viewDimension: '2d' } },
      { binding: 2, visibility: 4, buffer: { type: 'uniform' } },
      {
        binding: 3,
        visibility: 4,
        storageTexture: { format: 'rgba16float', access: 'write-only', viewDimension: '2d' },
      },
      { binding: 4, visibility: 4, buffer: { type: 'storage' } },
      { binding: 5, visibility: 4, texture: { sampleType: 'depth', viewDimension: '2d-array' } },
    ]);
  });
});

describe('StructBuffer', () => {
  const layout = reflect(SOURCE).struct('Params');

  it('按成员类型写入', () => {
    const buffer = new StructBuffer(layout).setAll({ scale: 0.5, direction: [1, 2, 3], flag: 7 });
    expect(new Float32Array(buffer.bytes)[0]).toBe(0.5);
    expect([...new Float32Array(buffer.bytes, 16, 3)]).toEqual([1, 2, 3]);
    expect(new Uint32Array(buffer.bytes)[7]).toBe(7);
  });

  it('写错名字或放不下会报错', () => {
    expect(() => new StructBuffer(layout).set('scael', 1)).toThrow('没有成员 scael');
    expect(() => new StructBuffer(layout).set('size', [1, 2, 3])).toThrow('放得下 2 个数');
  });
});
