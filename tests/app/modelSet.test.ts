import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { applyModelSet, modelSet } from '../../src/app/modelSet.ts';
import { readContent } from '../../tools/lib/content.ts';
import { ROOT } from '../../tools/lib/paths.ts';

const dome = {
  Model: { gltf: 'models/a/dome.glb', materials: { iron: 'materials/iron' }, castShadow: false },
};
const files = new Map<string, unknown>([
  ['model_sets/current', { use: 'plain' }],
  ['model_sets/plain', { note: '', models: {} }],
  ['model_sets/fine', { note: '', models: { 'models/a/dome.glb': { gltf: 'models/b/dome.glb' } } }],
  ['prefabs/dome', { components: {}, children: [{ components: dome }] }],
  ['prefabs/lamp', { components: { Model: { gltf: 'models/a/lamp.glb' } } }],
]);

describe('applyModelSet', () => {
  it('不指定时用 current.json 写的那套', () => {
    expect(applyModelSet(files)).toEqual(files);
  });

  it('换掉列出的模型和它的材质对照，别的字段、没列的模型不动', () => {
    const replaced = applyModelSet(files, 'fine');
    const model = { gltf: 'models/b/dome.glb', materials: {}, castShadow: false };
    expect(replaced.get('prefabs/dome')).toEqual({
      components: {},
      children: [{ components: { Model: model } }],
    });
    expect(replaced.get('prefabs/lamp')).toEqual(files.get('prefabs/lamp'));
  });

  it('套装名写错时说清缺哪个文件', () => {
    expect(() => applyModelSet(files, 'nope')).toThrow('没有模型套装 content/model_sets/nope.json');
  });
});

const content = readContent();
const sets = content.list('model_sets/').filter((file) => file !== 'model_sets/current');

it.each(sets)('%s 换的模型场景里都有，换上的文件都在', (file) => {
  const written = JSON.stringify(
    [...content.list('scenes/'), ...content.list('prefabs/')].map((place) =>
      content.load(place, z.unknown()),
    ),
  );
  for (const [from, { gltf }] of Object.entries(content.load(file, modelSet).models)) {
    expect(written).toContain(`"${from}"`);
    expect(existsSync(path.join(ROOT, 'public/assets', gltf)), gltf).toBe(true);
  }
});
