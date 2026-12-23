import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { World } from '../src/engine/ecs/world.ts';
import { lookConfig } from '../src/engine/render/look.ts';
import { materialConfig } from '../src/engine/render/materials/materialConfig.ts';
import { Model, Parent, SCENE_COMPONENTS, Transform } from '../src/engine/scene/components.ts';
import { EntityFactory } from '../src/engine/scene/entityFactory.ts';
import { camerasConfig, entityConfig, sceneConfig } from '../src/engine/scene/sceneConfig.ts';
import { weatherCycleSchema } from '../src/engine/weather/weather.ts';
import { readContent, readContentFiles } from '../tools/lib/content.ts';
import { ROOT } from '../tools/lib/paths.ts';

const content = readContent();
const SCHEMAS: Record<string, z.ZodType> = {
  'scenes/': sceneConfig,
  'prefabs/': entityConfig,
  'cameras/': camerasConfig,
  'materials/': materialConfig,
  'looks/': lookConfig,
  'weather/': weatherCycleSchema,
};

describe('content/', () => {
  for (const [directory, schema] of Object.entries(SCHEMAS)) {
    it.each(content.list(directory))('%s 符合格式', (file) => {
      expect(() => content.load(file, schema)).not.toThrow();
    });
  }

  it.each(content.list('scenes/'))('%s 引用的配置都存在', (file) => {
    const scene = content.load(file, sceneConfig);
    content.load(scene.weather, weatherCycleSchema);
    content.load(scene.look, lookConfig);
    const cameras = content.load(scene.cameras, camerasConfig);
    expect(Object.keys(cameras.shots)).toContain(cameras.default);
  });

  it('引用的模型都在仓库里，不指着只有本机才有的', () => {
    // `_` 开头的是本机试用的，不进仓库
    const shared = [...readContentFiles()].filter(([file]) => !path.basename(file).startsWith('_'));
    const models = shared.flatMap(([file, config]) =>
      [...JSON.stringify(config).matchAll(/"(models\/[^"]+\.glb)"/g)].map(([, model]) => ({ file, model })),
    );
    expect(models.length).toBeGreaterThan(0);
    const missing = models.filter(
      ({ model }) =>
        model.startsWith('models/_local/') || !existsSync(path.join(ROOT, 'public/assets', model)),
    );
    expect(missing).toEqual([]);
  });
});

it('打开页面先进的场景存在，它和它的机位都有给人看的名字', () => {
  const { scene } = content.load('start', z.object({ scene: z.string() }));
  const { title, cameras } = content.load(`scenes/${scene}`, sceneConfig);
  expect(title).toBeDefined();
  const { shots } = content.load(cameras, camerasConfig);
  expect(Object.values(shots).filter(({ label }) => label === undefined)).toEqual([]);
});

it('场景里标的每种位置都有怪会去待', () => {
  const marked = ['scenes/', 'prefabs/']
    .flatMap((directory) => content.list(directory))
    .flatMap((file) => slotKinds(content.load(file, z.unknown())));
  const wanted = JSON.stringify(content.list('creatures/').map((file) => content.load(file, z.unknown())));
  expect(marked.length).toBeGreaterThan(0);
  expect([...new Set(marked)].filter((kind) => !wanted.includes(`"${kind}"`))).toEqual([]);
});

/** 一份配置里所有 Slot 组件的 kind，嵌多深都算。 */
function slotKinds(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) =>
    key === 'Slot' ? [(child as { kind: string }).kind] : slotKinds(child),
  );
}

describe('EntityFactory', () => {
  const createFactory = (): { world: World; factory: EntityFactory } => {
    const world = new World();
    const factory = new EntityFactory(world, content);
    for (const component of SCENE_COMPONENTS) factory.registerComponent(component);
    return { world, factory };
  };

  it('展开预制体，外层组件优先，子实体挂在父实体下', () => {
    const { world, factory } = createFactory();
    const lamp = factory.spawn({
      prefab: 'prefabs/oil_lamp',
      components: { Transform: { position: [1, 2, 3] } },
      children: [],
    });
    expect([...world.require(lamp, Transform).position]).toEqual([1, 2, 3]);
    const children = [...world.query(Parent)].filter(([, parent]) => parent === lamp);
    expect(children.length).toBeGreaterThan(0);
  });

  it('写错组件名或字段时说清是哪个实体', () => {
    const { factory } = createFactory();
    const spawn = (components: Record<string, Record<string, unknown>>) => () =>
      factory.spawn({ name: '灯', components, children: [] });
    expect(spawn({ Lihgt: {} })).toThrow('灯：没有组件 Lihgt');
    expect(spawn({ [Model.name]: { gltf: 'a.glb', generator: 'box' } })).toThrow('灯 的 Model 有问题');
  });
});

it('场景和预制体用到的材质都有', () => {
  const known = new Set(content.list('materials/'));
  const used = ['scenes/', 'prefabs/']
    .flatMap((directory) => content.list(directory))
    .flatMap((file) =>
      [...JSON.stringify(content.load(file, z.unknown())).matchAll(/"(materials\/\w+)"/g)].map(
        ([, name]) => ({
          file,
          name,
        }),
      ),
    );
  expect(used.length).toBeGreaterThan(0);
  expect(used.filter(({ name }) => !known.has(name))).toEqual([]);
});
