import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { preprocess } from '../../../src/engine/gpu/preprocess.ts';
import { reflect } from '../../../src/engine/gpu/reflect.ts';
import { CURVE_SAMPLES } from '../../../src/plugins/vfx/effects/curves.ts';
import { layerLayout } from '../../../src/plugins/vfx/effects/layerRecord.ts';
import { blockLayout, emitterLayout } from '../../../src/plugins/vfx/emitters/emitterRecord.ts';

const read = (path: string): string => readFileSync(`src/${path}`, 'utf8');

/** 只看本文件里的结构体，不展开引擎的共用着色器。 */
function wgslStruct(file: string, name: string): ReturnType<ReturnType<typeof reflect>['struct']> {
  const path = `plugins/vfx/shaders/lib/${file}`;
  const source = read(path).replace(/^#include.*$/gm, '');
  return reflect(preprocess({ path }, () => source).code).struct(name);
}

interface AnyLayout {
  readonly name: string;
  readonly stride: number;
  readonly offsets: ReadonlyMap<string, number>;
}

describe('显存结构体和 WGSL 一致', () => {
  const cases: [string, AnyLayout][] = [
    ['layer.wgsl', layerLayout],
    ['emitter.wgsl', emitterLayout],
    ['emitter.wgsl', blockLayout],
  ];
  it.each(cases)('%s', (file, layout) => {
    const expected = wgslStruct(file, layout.name);
    expect([...layout.offsets].map(([field, offset]) => `${field}@${offset}`)).toEqual(
      [...expected.fields.values()].map(({ name, offset }) => `${name}@${offset}`),
    );
    expect(layout.stride).toBe(expected.size);
  });

  it('曲线采样数一致', () => {
    expect(read('plugins/vfx/shaders/lib/layer.wgsl')).toContain(`const CURVE_SAMPLES = ${CURVE_SAMPLES};`);
  });

  it('粒子大小与缓冲的分配一致', () => {
    const buffers = read('plugins/vfx/particles/particleBuffers.ts');
    expect(buffers).toContain(`PARTICLE_BYTES = ${wgslStruct('particle.wgsl', 'Particle').size};`);
    expect(buffers).toContain(
      `PARTICLE_LIGHT_BYTES = ${wgslStruct('particle_light.wgsl', 'ParticleLight').size};`,
    );
  });
});
