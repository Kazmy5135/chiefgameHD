import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { MeshPrimitive } from '../src/engine/assets/model.ts';
import { ModelGenerators } from '../src/engine/assets/modelGenerators.ts';
import { ModelSpawner } from '../src/engine/assets/modelSpawner.ts';
import { Random } from '../src/engine/core/random.ts';
import { World, type Entity } from '../src/engine/ecs/world.ts';
import type { MaterialLibrary } from '../src/engine/render/materials/materialLibrary.ts';
import { MeshUploader } from '../src/engine/render/meshBuffers.ts';
import { Model, ModelInstance } from '../src/engine/scene/components.ts';

const MODEL = { params: {}, materials: {}, castShadow: true };

/** 记下还占着多少字节的假显卡。 */
function createDevice(): { device: GPUDevice; used: () => number } {
  let used = 0;
  const createBuffer = ({ size }: GPUBufferDescriptor): object => {
    used += size;
    return { destroy: () => (used -= size) };
  };
  const device = { createBuffer, queue: { writeBuffer: () => undefined } };
  return { device: device as unknown as GPUDevice, used: () => used };
}

/** 一个三角形，挂在一根骨头上。 */
function skinnedTriangle(): MeshPrimitive {
  return {
    positions: new Float32Array(9),
    normals: new Float32Array(9),
    tangents: new Float32Array(12),
    uvs: new Float32Array(6),
    indices: new Uint32Array([0, 1, 2]),
    joints: new Uint16Array(12),
    weights: new Float32Array(12).fill(0.25),
    material: 'materials/shell',
  };
}

function createSpawner(): { world: World; spawner: ModelSpawner; used: () => number; crab: () => Entity } {
  const { device, used } = createDevice();
  const generators = new ModelGenerators();
  const root = { name: 'root', parent: -1, translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] };
  generators.register('crab', {
    params: z.strictObject({}),
    build: () =>
      ({
        name: 'crab',
        nodes: [{ ...root, skin: 0, primitives: [skinnedTriangle()] }],
        skins: [{ joints: [0], inverseBind: new Float32Array(16) }],
        clips: new Map(),
        materials: new Map(),
      }) as never,
  });
  const world = new World();
  const spawner = new ModelSpawner({
    generators,
    materials: { load: () => Promise.resolve({}) } as unknown as MaterialLibrary,
    meshes: new MeshUploader(device),
    random: new Random(1),
    baseUrl: '/',
    prepareMaterial: () => Promise.resolve(),
  });
  const crab = (): Entity => {
    const entity = world.create();
    world.set(entity, Model, { ...MODEL, generator: 'crab' });
    return entity;
  };
  return { world, spawner, used, crab };
}

beforeEach(() => void vi.stubGlobal('GPUBufferUsage', { VERTEX: 32, STORAGE: 128, INDEX: 16, COPY_DST: 8 }));
afterEach(() => void vi.unstubAllGlobals());

it('一只只换怪，显存不涨', async () => {
  const { world, spawner, used, crab } = createSpawner();
  const first = crab();
  await spawner.loadAll(world);
  const one = used();
  let current = first;
  for (let i = 0; i < 4; i++) {
    world.destroy(current);
    current = crab();
    await spawner.loadAll(world);
    world.releaseRemoved();
    expect(used()).toBe(one);
  }
});

it('还没加载完就没了的怪，也不占显存', async () => {
  const { world, spawner, used, crab } = createSpawner();
  const kept = crab();
  await spawner.loadAll(world);
  const one = used();
  const gone = crab();
  const loading = spawner.loadAll(world);
  world.destroy(gone);
  await loading;
  expect(world.get(kept, ModelInstance)).toBeDefined();
  expect(used()).toBe(one);
});

it('一个模型没下载成，报出来；清空世界后能接着用，再要时重新下载', async () => {
  const { world, spawner, crab } = createSpawner();
  const fetch = vi.fn(() => Promise.resolve({ ok: false, status: 404 }));
  vi.stubGlobal('fetch', fetch);
  const spawnMissing = (): unknown => world.set(world.create(), Model, { ...MODEL, gltf: 'missing.glb' });

  spawnMissing();
  await expect(spawner.loadAll(world)).rejects.toThrow('missing.glb 读取失败：404');
  await spawner.settle();
  world.clear();
  const entity = crab();
  await spawner.loadAll(world);
  expect(world.get(entity, ModelInstance)).toBeDefined();

  spawnMissing();
  await expect(spawner.loadAll(world)).rejects.toThrow('missing.glb');
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('运行中刷出的怪没加载成，下一帧抛出，不会每帧重试', async () => {
  const { world, spawner } = createSpawner();
  const fetch = vi.fn(() => Promise.resolve({ ok: false, status: 500 }));
  vi.stubGlobal('fetch', fetch);
  const update = (): void => spawner.system.update({ world } as never);
  world.set(world.create(), Model, { ...MODEL, gltf: 'broken.glb' });
  update();
  await spawner.settle();
  expect(update).toThrow('broken.glb');
  expect(update).toThrow('broken.glb');
  expect(fetch).toHaveBeenCalledTimes(1);
});
