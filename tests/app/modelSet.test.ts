import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { applyModelSet, modelSet } from '../../src/app/modelSet.ts';
import { ContentLibrary } from '../../src/engine/content/contentLibrary.ts';
import { entityConfig, sceneConfig } from '../../src/engine/scene/sceneConfig.ts';
import { readContent } from '../../tools/lib/content.ts';
import { ROOT } from '../../tools/lib/paths.ts';

const place = { Transform: { position: [1, 2, 3] } };
const model = (gltf: string): object => ({ Model: { gltf, materials: { iron: 'materials/iron_cast' } } });
const fine = {
  note: '',
  replace: {
    'dome.glb': [{ gltf: 'fine/dome.glb' }, { gltf: 'fine/deck.glb', position: [0, 1, 0] }],
    'path.glb': [],
  },
  add: { 'scenes/town': [{ gltf: 'fine/paths.glb' }] },
};
const files = new Map<string, unknown>([
  ['model_sets/current', { use: 'plain' }],
  ['model_sets/plain', { note: '', replace: {} }],
  ['model_sets/fine', fine],
  ['prefabs/dome', { components: { ...model('dome.glb'), Solid: {} }, children: [{ name: 'lamp' }] }],
  ['prefabs/lamp', { components: model('lamp.glb') }],
  ['scenes/town', { entities: [{ name: 'path', components: { ...place, ...model('path.glb') } }] }],
]);

/** GLB 开头那段 JSON 里的节点名。 */
function nodeNames(file: string): string[] {
  const bytes = readFileSync(file);
  const { nodes } = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as {
    nodes: { name?: string }[];
  };
  return nodes.map(({ name }) => name ?? '');
}

describe('applyModelSet', () => {
  it('不指定时用 current.json 写的那套', () => {
    expect(applyModelSet(files)).toEqual(files);
  });

  it('本机的 _current.json 优先', () => {
    const local = new Map(files).set('model_sets/_current', { use: 'fine' });
    expect(applyModelSet(local).get('scenes/town')).toEqual(applyModelSet(files, 'fine').get('scenes/town'));
  });

  it('一件换成几件，挂在原来的实体下，别的组件和子实体还在', () => {
    const replaced = applyModelSet(files, 'fine');
    expect(replaced.get('prefabs/dome')).toEqual({
      components: { Solid: {} },
      children: [
        { name: 'lamp' },
        { components: { Transform: {}, Model: { gltf: 'fine/dome.glb' } } },
        { components: { Transform: { position: [0, 1, 0] }, Model: { gltf: 'fine/deck.glb' } } },
      ],
    });
    expect(replaced.get('prefabs/lamp')).toEqual(files.get('prefabs/lamp'));
  });

  it('生成器做的模型按它读的配置换', () => {
    const Model = { generator: 'creature_blockout', params: { config: 'creatures/crab/blockout' } };
    const set = { note: '', replace: { 'creatures/crab/blockout': [{ gltf: 'fine/crab.glb' }] } };
    const all = new Map<string, unknown>([
      ['model_sets/fine', set],
      ['prefabs/crab', { components: { Creature: {}, Model } }],
    ]);
    expect(applyModelSet(all, 'fine').get('prefabs/crab')).toEqual({
      components: { Creature: {} },
      children: [{ components: { Transform: {}, Model: { gltf: 'fine/crab.glb' } } }],
    });
  });

  it('挂在骨头上的子实体移到换上的第一件底下，不然找不到骨头', () => {
    const wake = { components: { Attachment: { node: 'foot' } } };
    const all = new Map(files).set('prefabs/dome', {
      components: model('dome.glb'),
      children: [{ name: 'lamp' }, wake],
    });
    expect(applyModelSet(all, 'fine').get('prefabs/dome')).toMatchObject({
      children: [
        { name: 'lamp' },
        { components: { Model: { gltf: 'fine/dome.glb' } }, children: [wake] },
        { components: { Model: { gltf: 'fine/deck.glb' } } },
      ],
    });
    all.set('prefabs/path', { components: model('path.glb'), children: [wake] });
    expect(() => applyModelSet(all, 'fine')).toThrow('path.glb 被拿掉了');
  });

  it('几件合成一件：原来的拿掉，合好的加进场景', () => {
    expect(applyModelSet(files, 'fine').get('scenes/town')).toEqual({
      entities: [
        { name: 'path', components: place, children: [] },
        { components: { Transform: {}, Model: { gltf: 'fine/paths.glb' } } },
      ],
    });
  });

  it('套装名写错时说清缺哪个文件', () => {
    expect(() => applyModelSet(files, 'nope')).toThrow('没有模型套装 content/model_sets/nope.json');
  });
});

const content = readContent();
const anything = z.unknown();
const original = new Map(content.list('').map((file) => [file, content.load(file, anything)]));

/** 本机试用的套装也在这里查。 */
describe.each(content.list('model_sets/').filter((file) => !file.endsWith('current')))('%s', (file) => {
  const { replace, add } = content.load(file, modelSet);

  it('要换的模型都有人用，换上的文件都在', () => {
    const written = JSON.stringify([...original].filter(([name]) => /^(scenes|prefabs)\//.test(name)));
    for (const from of Object.keys(replace)) expect(written).toContain(`"${from}"`);
    for (const { gltf } of [...Object.values(replace), ...Object.values(add)].flat())
      expect(existsSync(path.join(ROOT, 'public/assets', gltf)), gltf).toBe(true);
  });

  it('挂在骨头上的，换上的模型里都有那根骨头', () => {
    const files = applyModelSet(original, file.replace('model_sets/', ''));
    const prefabs = [...files].filter(([name]) => name.startsWith('prefabs/'));
    const worn = prefabs.flatMap(([, prefab]) => entityConfig.parse(prefab).children);
    for (const { components, children } of worn) {
      const wanted = children.flatMap((child) => child.components.Attachment?.node ?? []);
      if (wanted.length === 0) continue;
      const { gltf } = components.Model as { gltf: string };
      expect(nodeNames(path.join(ROOT, 'public/assets', gltf)), gltf).toEqual(expect.arrayContaining(wanted));
    }
  });

  it('空着拿掉的部件，有另加的模型顶上', () => {
    const removed = Object.keys(replace).filter((from) => replace[from].length === 0);
    // 漏写 add 时格式照样对，场景里却少一整条栈道
    if (removed.length > 0) expect(Object.values(add).flat(), removed.join('、')).not.toHaveLength(0);
  });

  it('换完的场景和预制体仍符合格式', () => {
    const replaced = new ContentLibrary(applyModelSet(original, file.replace('model_sets/', '')));
    for (const scene of replaced.list('scenes/')) replaced.load(scene, sceneConfig);
    for (const prefab of replaced.list('prefabs/')) replaced.load(prefab, entityConfig);
  });
});
