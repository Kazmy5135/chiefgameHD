import { Document, type Accessor, type Node } from '@gltf-transform/core';
import { mat4 } from 'wgpu-matrix';
import { describe, expect, it } from 'vitest';
import { parseGlb } from '../src/engine/assets/gltfLoader.ts';
import type { ModelAsset } from '../src/engine/assets/model.ts';
import { World } from '../src/engine/ecs/world.ts';
import { activePrimitives, selectLods, type LodGroup } from '../src/engine/render/lod.ts';
import type { RenderPrimitive } from '../src/engine/render/renderPrimitive.ts';
import { perspective } from '../src/engine/render/view.ts';
import { ModelInstance, WorldMatrix, type ModelInstanceData } from '../src/engine/scene/components.ts';
import { mergeLods } from '../tools/models/mergeLods.ts';
import { packMeshes } from '../tools/models/packMeshes.ts';
import { createGltfIO } from '../tools/lib/gltf.ts';

/** 每个名字一个节点；同名的网格共用。数字是三角形个数。 */
function buildLevel(nodes: Readonly<Record<string, number>>): Document {
  const document = new Document();
  const buffer = document.createBuffer();
  const material = document.createMaterial('materials/iron_cast');
  const root = document.createNode('root');
  document.createScene().addChild(root);
  const meshes = new Map<number, ReturnType<Document['createMesh']>>();
  for (const [name, triangles] of Object.entries(nodes)) {
    let mesh = meshes.get(triangles);
    if (!mesh) {
      const corners = Array.from({ length: triangles * 3 }, (_, i) => i);
      const positions = corners.flatMap((i) => [i % 3 === 1 ? 1 : 0, i % 3 === 2 ? 1 : 0, Math.floor(i / 3)]);
      const accessor = (
        array: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>,
        type: 'VEC3' | 'SCALAR',
      ): Accessor => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
      const primitive = document
        .createPrimitive()
        .setAttribute('POSITION', accessor(new Float32Array(positions), 'VEC3'))
        .setIndices(accessor(new Uint16Array(corners), 'SCALAR'))
        .setMaterial(material);
      mesh = document.createMesh(name).addPrimitive(primitive);
      meshes.set(triangles, mesh);
    }
    root.addChild(document.createNode(name).setMesh(mesh));
  }
  return document;
}

async function merged(...levels: readonly Readonly<Record<string, number>>[]): Promise<ModelAsset> {
  const [finest, ...coarser] = levels.map(buildLevel);
  mergeLods(
    finest,
    coarser.map((document, i) => ({ document, error: 0.01 * (i + 1) })),
  );
  packMeshes(finest);
  return parseGlb(await (await createGltfIO()).writeBinary(finest), 'crab');
}

const triangleCounts = (asset: ModelAsset, name: string): number[] => {
  const { primitives, lods = [] } = asset.nodes.find((node) => node.name === name)!;
  const levels = [primitives, ...lods.map((lod) => lod.primitives)];
  return levels.map((level) => level.reduce((sum, { indices }) => sum + indices.length / 3, 0));
};

describe('各级合进一个 GLB', () => {
  it('低级别挂在同名节点下，不多出节点；少了的到那一级不画，多出来的只在远处画', async () => {
    const asset = await merged({ hull: 8, rivet: 3 }, { hull: 4 }, { hull: 2, stand_in: 1 });
    expect(asset.nodes.map(({ name }) => name)).toEqual(['root', 'hull', 'rivet', 'stand_in']);
    expect(triangleCounts(asset, 'hull')).toEqual([8, 4, 2]);
    expect(triangleCounts(asset, 'rivet')).toEqual([3, 0, 0]);
    expect(triangleCounts(asset, 'stand_in')).toEqual([0, 0, 1]);
    expect(asset.nodes[1].lods!.map(({ error }) => error)).toEqual([0.01, 0.02]);
  });

  it('几个节点共用的网格每一级都只有一份', async () => {
    const asset = await merged({ left: 6, right: 6 }, { left: 2, right: 2 });
    const [left, right] = asset.nodes.slice(1);
    expect(left.primitives[0]).toBe(right.primitives[0]);
    expect(left.lods![0].primitives[0]).toBe(right.lods![0].primitives[0]);
  });

  it('网格压缩不改顶点数值', async () => {
    const [before] = buildLevel({ hull: 5 }).getRoot().listMeshes()[0].listPrimitives();
    const asset = await merged({ hull: 5 });
    const { positions, indices } = asset.nodes[1].primitives[0];
    const corners = (values: ArrayLike<number>, order: ArrayLike<number>): string[] =>
      Array.from(order, (vertex) => [0, 1, 2].map((axis) => values[vertex * 3 + axis]).join()).sort();
    expect(corners(positions, indices)).toEqual(
      corners(before.getAttribute('POSITION')!.getArray()!, before.getIndices()!.getArray()!),
    );
  });

  it('只在远处出现的蒙皮件用最细一级的骨架，没绑骨的件不带骨架', () => {
    const [finest, coarse] = [buildLevel({ hull: 2 }), buildLevel({ hull: 1, tail: 3 })];
    const skin = finest.createSkin('rig');
    const find = (document: Document, name: string): Node =>
      document
        .getRoot()
        .listNodes()
        .find((node) => node.getName() === name)!;
    find(coarse, 'tail').setSkin(coarse.createSkin('rig'));
    mergeLods(finest, [{ document: coarse, error: 0.01 }]);
    expect(find(finest, 'tail').getSkin()).toBe(skin);
    expect(find(finest, 'tail_lod1').getSkin()).toBe(skin);
    expect(find(finest, 'hull_lod1').getSkin()).toBeNull();
  });

  it('低级别用了新材质会报错', () => {
    const coarse = buildLevel({ hull: 1 });
    coarse.getRoot().listMaterials()[0].setName('materials/tar');
    expect(() => {
      mergeLods(buildLevel({ hull: 2 }), [{ document: coarse, error: 0.01 }]);
    }).toThrow('materials/tar');
  });
});

describe('按画面上的偏差选级', () => {
  const HEIGHT = 1080;
  const projection = perspective(Math.PI / 2, 16 / 9, 0.1);
  const primitive = (name: string): RenderPrimitive => ({ name }) as unknown as RenderPrimitive;

  function setup(): { group: LodGroup; look: (distance: number, isCut?: boolean) => number } {
    const world = new World();
    const entity = world.create();
    const group: LodGroup = {
      node: 0,
      bounds: [0, 0, 0, 1],
      levels: [0, 0.01, 0.03].map((error, i) => ({ error, primitives: [primitive(`lod${i}`)] })),
      current: 0,
    };
    const asset = { nodes: [{}] } as unknown as ModelAsset;
    const globals = new Float32Array(mat4.identity());
    const model = { asset, globals, lodGroups: [group] } as unknown as ModelInstanceData;
    world.set(entity, ModelInstance, model);
    world.set(entity, WorldMatrix, {
      current: mat4.identity(),
      previous: mat4.identity(),
      motion: 'still',
    });
    return {
      group,
      look: (distance, isCut = false) => {
        const camera = { position: [0, 0, distance], view: mat4.identity(), projection };
        selectLods(world, { camera, height: HEIGHT, maxPixelError: 1, isCut });
        expect(activePrimitives(model)).toEqual(group.levels[group.current].primitives);
        return group.current;
      },
    };
  }

  // 视角 90 度、1080 像素高：离表面 d 米时，1 米占 540 / d 像素；1 厘米到 5.4 米处正好 1 像素
  it('偏差不到一个像素才换粗', () => {
    const { look } = setup();
    expect([1.2, 6.3, 6.5, 17, 17.3, 200].map((distance) => look(distance))).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('相机在分界上来回晃不会跳级，走近够多才换细', () => {
    const { look } = setup();
    expect([6.5, 6.3, 6.5, 5.5, 5.2].map((distance) => look(distance))).toEqual([1, 1, 1, 1, 0]);
  });

  it('矩阵坏了也挑得出一级，不会让整局停住', () => {
    expect(setup().look(NaN)).toBe(0);
  });

  it('切镜头后只看现在的距离', () => {
    const { look } = setup();
    look(6.5);
    expect(look(6.3, true)).toBe(0);
  });
});
