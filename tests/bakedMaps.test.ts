import { Document, WebIO } from '@gltf-transform/core';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { parseGlb } from '../src/engine/assets/gltfLoader.ts';
import type { MeshPrimitive } from '../src/engine/assets/model.ts';
import { ModelGenerators } from '../src/engine/assets/modelGenerators.ts';
import { ModelSpawner } from '../src/engine/assets/modelSpawner.ts';
import { Random } from '../src/engine/core/random.ts';
import { World } from '../src/engine/ecs/world.ts';
import type { MaterialLibrary } from '../src/engine/render/materials/materialLibrary.ts';
import { MeshUploader } from '../src/engine/render/meshBuffers.ts';
import { Model } from '../src/engine/scene/components.ts';

const ATLAS_UVS = [0, 0, 1, 0, 0, 0.5];

/** 每个材质名一个三角形，全部共用同一套烘焙贴图。 */
function buildGlb(names: readonly string[], maps: 'both' | 'normal' = 'both'): Promise<Uint8Array> {
  const document = new Document();
  const buffer = document.createBuffer();
  const attribute = (type: 'VEC2' | 'VEC3', values: number[]): ReturnType<Document['createAccessor']> =>
    document.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buffer);
  const image = (byte: number): ReturnType<Document['createTexture']> =>
    document
      .createTexture()
      .setImage(new Uint8Array([byte]))
      .setMimeType('image/png');
  const [normal, masks] = [image(1), image(2)];

  const mesh = document.createMesh();
  for (const name of names) {
    const material = document.createMaterial(name).setNormalTexture(normal);
    material.getNormalTextureInfo()!.setTexCoord(1);
    if (maps === 'both') material.setOcclusionTexture(masks).getOcclusionTextureInfo()!.setTexCoord(1);
    mesh.addPrimitive(
      document
        .createPrimitive()
        .setAttribute('POSITION', attribute('VEC3', [0, 0, 0, 1, 0, 0, 0, 1, 0]))
        .setAttribute('TEXCOORD_0', attribute('VEC2', [0, 0, 3, 0, 0, 3]))
        .setAttribute('TEXCOORD_1', attribute('VEC2', ATLAS_UVS))
        .setMaterial(material),
    );
  }
  document.createScene().addChild(document.createNode().setMesh(mesh));
  return new WebIO().writeBinary(document);
}

describe('模型自带的烘焙贴图', () => {
  it('读出图集 UV 和两张图，同一张图只包一次', async () => {
    const asset = await parseGlb(
      await buildGlb(['materials/iron_cast#a', 'materials/copper_aged#a']),
      'crab',
    );
    expect([...asset.nodes[0].primitives[0].atlasUvs!]).toEqual(ATLAS_UVS);
    const [iron, copper] = [...asset.baked!.values()];
    expect(new Uint8Array(await iron.normal.arrayBuffer())).toEqual(new Uint8Array([1]));
    expect(new Uint8Array(await iron.masks.arrayBuffer())).toEqual(new Uint8Array([2]));
    expect(copper.masks).toBe(iron.masks);
  });

  it('图集上的法线不当成普通材质的法线贴图', async () => {
    const asset = await parseGlb(await buildGlb(['shell']), 'crab');
    expect(asset.materials.get('shell')!.textures).toEqual({});
  });

  it('只给一张会报错', async () => {
    await expect(parseGlb(await buildGlb(['materials/iron_cast'], 'normal'), 'crab')).rejects.toThrow(
      '要一起给',
    );
  });
});

describe('材质槽名', () => {
  const slots = ['materials/iron_cast#shell', 'body'];
  const maps = { normal: new Blob(['n']), masks: new Blob(['m']) };

  async function loadedMaterials(materials: Record<string, string>): Promise<unknown[][]> {
    const generators = new ModelGenerators();
    const params = Model.schema.parse({ generator: 'slots' });
    generators.register('slots', {
      params: z.strictObject({}),
      build: () => ({
        name: 'slots',
        nodes: [
          {
            name: 'root',
            parent: -1,
            translation: [0, 0, 0],
            rotation: [0, 0, 0, 1],
            scale: [1, 1, 1],
            primitives: slots.map(triangle),
          },
        ],
        skins: [],
        clips: new Map(),
        materials: new Map(),
        baked: new Map(slots.map((slot) => [slot, maps])),
      }),
    });
    const load = vi.fn(() => Promise.resolve({}));
    const spawner = new ModelSpawner({
      generators,
      materials: { load } as unknown as MaterialLibrary,
      meshes: { upload: () => ({}) } as unknown as MeshUploader,
      random: new Random(1),
      baseUrl: '',
      prepareMaterial: () => Promise.resolve(),
    });
    const world = new World();
    world.set(world.create(), Model, { ...params, materials });
    await spawner.loadAll(world);
    return load.mock.calls;
  }

  it('写材质库的名字就直接用，# 后面不算；场景的映射优先，烘焙贴图都跟着', async () => {
    expect(await loadedMaterials({ body: 'materials/brass_worn' })).toEqual([
      ['materials/iron_cast', maps],
      ['materials/brass_worn', maps],
    ]);
  });
});

it('图集 UV 存成 16 位，排在每个顶点的最后', () => {
  vi.stubGlobal('GPUBufferUsage', { VERTEX: 32, STORAGE: 128, INDEX: 16, COPY_DST: 8 });
  const written: ArrayBufferView[] = [];
  const device = {
    createBuffer: () => ({}),
    queue: { writeBuffer: (_: unknown, __: number, data: ArrayBufferView) => written.push(data) },
  } as unknown as GPUDevice;
  new MeshUploader(device).upload(triangle('any'));
  vi.unstubAllGlobals();
  const attributes = written[1];
  const packed = new Uint16Array(attributes.buffer, attributes.byteOffset, attributes.byteLength / 2);
  expect([packed[14], packed[15], packed[30], packed[31]]).toEqual([0, 0, 65535, 0]);
});

function triangle(material: string): MeshPrimitive {
  return {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    tangents: new Float32Array(12),
    uvs: new Float32Array(6),
    atlasUvs: new Float32Array(ATLAS_UVS),
    indices: new Uint32Array([0, 1, 2]),
    material,
  };
}
