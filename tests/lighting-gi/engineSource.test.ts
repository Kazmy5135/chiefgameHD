import { mat4 } from 'wgpu-matrix';
import { beforeEach, describe, expect, test } from 'vitest';
import {
  Light,
  ModelInstance,
  Parent,
  World,
  WorldMatrix,
  type Entity,
  type ModelAsset,
  type ModelInstanceData,
  type Triple,
} from '#engine';
import { EngineSource } from '../../src/plugins/lighting-gi/engineSource.ts';
import { packLights } from '../../src/plugins/lighting-gi/trace/lightList.ts';
import { box, model } from './support/shapes.ts';

const GLOW: Triple = [160, 82, 24];

let world: World;
let source: EngineSource;

beforeEach(() => {
  world = new World();
  source = new EngineSource(world);
});

function spawn(parent?: Entity, matrix = mat4.identity()): Entity {
  const entity = world.create();
  world.set(entity, WorldMatrix, { current: matrix, previous: matrix, motion: 'still' });
  if (parent !== undefined) world.set(entity, Parent, parent);
  return entity;
}

/** 引擎载入模型后挂上的数据，这里只填适配层会读的。 */
function instanceOf(asset: ModelAsset, alphaModes: readonly string[] = ['opaque']): ModelInstanceData {
  const primitives = alphaModes.map((alphaMode) => ({
    material: { config: { alphaMode, average: { albedo: [0.5, 0.5, 0.5], emissive: GLOW } } },
  }));
  const globals = new Float32Array(mat4.identity());
  const instance = { asset, globals, previousGlobals: globals.slice(), primitives };
  return instance as unknown as ModelInstanceData;
}

function spawnModel(parent?: Entity, instance = instanceOf(model('box', box([1, 1, 1])))): Entity {
  const entity = spawn(parent);
  world.set(entity, ModelInstance, instance);
  return entity;
}

function spawnLight(config: object, parent?: Entity, matrix?: Float32Array): void {
  world.set(spawn(parent, matrix), Light, Light.schema.parse(config));
}

const isLit = (entity: Entity): boolean =>
  source
    .models()
    .find(({ key }) => key === entity)!
    .surfaces.get('default')!.emissiveIsLit;

describe('自发光旁边有没有另摆的灯', () => {
  const lamp = { kind: 'point', intensity: 60 };

  test('灯的预制体：灯罩和灯是同一个空父实体的孩子', () => {
    const prefab = spawn();
    const glass = spawnModel(prefab);
    spawnLight(lamp, prefab);
    expect(isLit(glass)).toBe(true);
  });

  test('灯直接挂在模型上算；挂在同一个模型上的别的发光物不算', () => {
    const dome = spawnModel();
    const ember = spawnModel(dome);
    spawnLight(lamp, dome);
    expect(isLit(dome)).toBe(true);
    expect(isLit(ember)).toBe(false);
  });

  test('互不相干的不算', () => {
    const eyes = spawnModel();
    spawnLight(lamp);
    expect(isLit(eyes)).toBe(false);
  });
});

describe('模型', () => {
  test('没变时交出同一份表面；半透明材质不列出', () => {
    const asset = model('window', box([1, 1, 1]), box([1, 1, 1], [0, 0, 0], 'glass'));
    spawnModel(undefined, instanceOf(asset, ['opaque', 'blend']));
    const [first] = source.models();
    const [second] = source.models();
    expect([...first.surfaces.keys()]).toEqual(['default']);
    expect(second.surfaces).toBe(first.surfaces);
  });

  test('顺序只看实体编号，不看谁先载入完', () => {
    const [first, second] = [spawn(), spawn()];
    for (const entity of [second, first]) {
      world.set(entity, ModelInstance, instanceOf(model('box', box([1, 1, 1]))));
    }
    expect(source.models().map(({ key }) => key)).toEqual([first, second]);
  });

  test('节点动过一次的模型，停下来也继续给姿态', () => {
    const instance = instanceOf(model('door', box([1, 1, 1])));
    spawnModel(undefined, instance);
    expect(source.models()[0].pose).toBeUndefined();
    instance.globals[12] = 0.5;
    expect(source.models()[0].pose).toBe(instance.globals);
    instance.previousGlobals.set(instance.globals);
    expect(source.models()[0].pose).toBe(instance.globals);
  });
});

describe('灯', () => {
  test('换到世界空间，朝实体的 -Y 照，闪烁取平均，关着的不算', () => {
    const matrix = mat4.rotateX(mat4.translation([1, 2, 3]), Math.PI / 2);
    spawnLight({ kind: 'spot', color: [1, 0.5, 0], intensity: 100, flicker: 0.2 }, undefined, matrix);
    spawnLight({ kind: 'point', intensity: 0 });
    const lights = source.lights();
    expect(lights).toHaveLength(1);
    expect(Array.from(lights[0].position)).toEqual([1, 2, 3]);
    expect(lights[0].direction[2]).toBeCloseTo(-1);
    expect(lights[0].intensity).toEqual([90, 45, 0]);
  });

  test.each([NaN, Infinity, 1e20])('挂着它的骨头算成 %d 时不照', (broken) => {
    spawnLight({ kind: 'point', intensity: 100 }, undefined, mat4.translation([0, broken, 0]));
    expect(source.lights()).toEqual([]);
  });

  test('聚光灯打包后，内角以内全亮，外角以外全黑', () => {
    spawnLight({ kind: 'spot', intensity: 1, innerAngle: 20, outerAngle: 40 });
    const [scale, offset] = new Float32Array(packLights(source.lights())).subarray(17, 19);
    const edge = (degrees: number): number => Math.cos((degrees * Math.PI) / 180) * scale + offset;
    expect(edge(20)).toBeCloseTo(1);
    expect(edge(40)).toBeCloseTo(0);
  });

  test('没有灯时也给得出一个非空缓冲', () => {
    expect(packLights([]).byteLength).toBeGreaterThan(0);
  });
});
