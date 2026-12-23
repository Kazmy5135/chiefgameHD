import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { preprocess } from '../../src/engine/gpu/preprocess.ts';
import { reflect, type ShaderReflection } from '../../src/engine/gpu/reflect.ts';
import { StructBuffer, type UniformValue } from '../../src/engine/gpu/structLayout.ts';
import { materialConfig } from '../../src/engine/render/materials/materialConfig.ts';
import type { MaterialModel } from '../../src/engine/render/materials/materialModels.ts';
import { BAKED_TEXTURES } from '../../src/plugins/materials/models/define.ts';
import { MATERIAL_MODELS } from '../../src/plugins/materials/models/index.ts';

const ROOT = join(import.meta.dirname, '../..');
const CONFIG_DIR = join(ROOT, 'content/materials');

const configs = readdirSync(CONFIG_DIR)
  .filter((file) => file.endsWith('.json'))
  .map((file) => {
    const text = readFileSync(join(CONFIG_DIR, file), 'utf8');
    return { name: file.replace('.json', ''), config: materialConfig.parse(JSON.parse(text)) };
  });

/** 只看材质自己的声明；引擎的共用文件和这里无关。支持烘焙贴图的模型按带图时算，那时贴图最全。 */
function reflectModel({ shader, textures = {} }: MaterialModel): ShaderReflection {
  const read = (path: string): string =>
    path.startsWith('engine/') ? '' : readFileSync(join(ROOT, 'src', path), 'utf8');
  return reflect(preprocess({ path: shader, defines: { BAKED: 'bakedMaskMap' in textures } }, read).code);
}

describe.each(Object.entries(MATERIAL_MODELS))('材质模型 %s', (_, model) => {
  const reflection = reflectModel(model);
  const layout = reflection.struct('MaterialParams');

  it('默认参数和 WGSL 的 MaterialParams 一一对应', () => {
    expect(Object.keys(model.params).sort()).toEqual([...layout.fields.keys()].sort());
  });

  it('默认参数的长度和 WGSL 类型一致', () => {
    for (const [name, value] of Object.entries(model.params)) {
      const expected = layout.fields.get(name)!.size / 4;
      expect(componentCount(value), name).toBe(expected);
    }
  });

  it('贴图和 WGSL 声明一一对应', () => {
    const declared = reflection.bindings.filter((binding) => binding.type.startsWith('texture_'));
    expect(Object.keys(model.textures ?? {}).sort()).toEqual(declared.map((binding) => binding.name).sort());
  });
});

/** 引擎自带的 standard 模型不归这里查。 */
const ownConfigs = configs.filter(({ config }) => config.model in MATERIAL_MODELS);

describe.each(ownConfigs)('材质配置 $name', ({ config }) => {
  const model = MATERIAL_MODELS[config.model]!;

  it('参数都是模型认识的，长度对得上', () => {
    const buffer = new StructBuffer(reflectModel(model).struct('MaterialParams'));
    buffer.setAll(model.params).setAll(config.params);
    for (const [name, value] of Object.entries(config.params)) {
      expect(componentCount(value), name).toBe(componentCount(model.params[name]!));
    }
  });

  it('贴图给全了，文件也在', () => {
    const required = Object.keys(model.textures ?? {}).filter((name) => !(name in BAKED_TEXTURES));
    expect(Object.keys(config.textures).sort()).toEqual(required.sort());
    for (const path of Object.values(config.textures)) {
      expect(existsSync(join(ROOT, 'public/assets', path)), path).toBe(true);
    }
  });

  it('覆盖率在 0 到 1 之间', () => {
    for (const [name, value] of Object.entries(config.params)) {
      if (!name.endsWith('Amount')) continue;
      expect(value, name).toBeGreaterThanOrEqual(0);
      expect(value, name).toBeLessThanOrEqual(1);
    }
  });
});

it('导出约定里的材质名和配置文件一致', () => {
  const guide = readFileSync(join(CONFIG_DIR, 'README.md'), 'utf8');
  const table = guide.slice(guide.indexOf('## 5.'), guide.indexOf('## 6.'));
  const listed = table
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .flatMap((line) => [...line.split('|')[2]!.matchAll(/`([a-z_]+)`/g)].map((match) => match[1]!));
  expect(listed.sort()).toEqual(configs.map(({ name }) => name).sort());
});

function componentCount(value: UniformValue): number {
  return typeof value === 'number' ? 1 : value.length;
}
