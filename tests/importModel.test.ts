import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Document } from '@gltf-transform/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attachMaps } from '../tools/models/attachMaps.ts';
import { generateLods } from '../tools/models/generateLods.ts';
import { packMeshes } from '../tools/models/packMeshes.ts';

/** 1 米见方、切成 n×n 格的板，中间鼓起 height 米；另带一颗 2 毫米的小颗粒。 */
function plate(n: number, height: number): Document {
  const document = new Document();
  const buffer = document.createBuffer();
  const positions: number[] = [];
  const indices: number[] = [];
  for (let y = 0; y <= n; y++) {
    for (let x = 0; x <= n; x++) {
      const bump = Math.sin((Math.PI * x) / n) * Math.sin((Math.PI * y) / n);
      const corner = y * (n + 1) + x;
      positions.push(x / n, bump * height, y / n);
      if (x < n && y < n) {
        indices.push(corner, corner + n + 1, corner + 1, corner + 1, corner + n + 1, corner + n + 2);
      }
    }
  }
  const speck = positions.length / 3;
  positions.push(0.5, 0.5, 0.5, 0.502, 0.5, 0.5, 0.5, 0.5, 0.502);
  indices.push(speck, speck + 1, speck + 2);
  const primitive = document
    .createPrimitive()
    .setAttribute(
      'POSITION',
      document.createAccessor().setType('VEC3').setArray(new Float32Array(positions)).setBuffer(buffer),
    )
    .setIndices(
      document.createAccessor().setType('SCALAR').setArray(new Uint32Array(indices)).setBuffer(buffer),
    );
  const mesh = document.createMesh('plate').addPrimitive(primitive);
  document.createScene().addChild(document.createNode('plate').setMesh(mesh));
  return document;
}

async function trianglesPerLevel(document: Document, errors: readonly number[]): Promise<number[]> {
  const [mesh] = document.getRoot().listMeshes();
  const lods = await generateLods(document, errors);
  return lods.map(({ meshes }) => meshes.get(mesh)!.listPrimitives()[0].getIndices()!.getCount() / 3);
}

describe('自动减面', () => {
  it('偏差放得越宽面越少，比偏差小的颗粒去掉', async () => {
    const [fine, coarse] = await trianglesPerLevel(plate(32, 0.2), [0.002, 0.02]);
    expect(fine).toBeLessThan(2048);
    expect(coarse).toBeLessThan(fine / 2);
    // 平板两个三角形就够，颗粒没留下
    expect(await trianglesPerLevel(plate(8, 0), [0.01])).toEqual([2]);
  });

  it('省不了多少面的级别不留', async () => {
    expect(await trianglesPerLevel(plate(8, 0), [0.01, 0.02, 0.03])).toEqual([2]);
  });
});

describe('GLB 旁边的贴图', () => {
  let directory = '';
  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'import-model-'));
    const files = ['crab_shell_normal', 'crab_shell_mask', 'crab_body_normal'];
    await Promise.all(files.map((file) => writeFile(path.join(directory, `${file}.png`), file)));
  });
  afterAll(() => rm(directory, { recursive: true }));

  it('按图集名补上，几个材质共用一张；两张不齐就不带，并说出是哪个材质', async () => {
    const document = new Document();
    const [iron, copper] = ['iron_cast#shell', 'copper_aged#shell', 'keratin#body'].map((name) =>
      document.createMaterial(`materials/${name}`),
    );
    expect(await attachMaps(document, directory, 'crab')).toEqual(['materials/keratin#body']);
    expect(iron.getNormalTexture()!.getName()).toBe('crab_shell_normal');
    expect(iron.getOcclusionTextureInfo()!.getTexCoord()).toBe(1);
    expect(copper.getOcclusionTexture()).toBe(iron.getOcclusionTexture());
  });
});

it('压缩网格时顶点最多挪 0.05 毫米，三角形一个不少', async () => {
  const document = plate(16, 0.123456);
  const corners = (): number[][] => {
    const primitive = document.getRoot().listMeshes()[0].listPrimitives()[0];
    const position = primitive.getAttribute('POSITION')!;
    return [...primitive.getIndices()!.getArray()!].map((vertex) => position.getElement(vertex, []));
  };
  const key = (point: number[]): string => point.map((value) => value.toFixed(3)).join();
  const before = corners();
  packMeshes(document);
  const after = corners();
  expect(after.length).toBe(before.length);
  for (const point of after) {
    const nearest = Math.min(...before.map((other) => Math.hypot(...other.map((v, i) => v - point[i]))));
    expect(nearest).toBeLessThan(5.3e-5);
  }
  expect(new Set(after.map(key)).size).toBe(new Set(before.map(key)).size);
});
