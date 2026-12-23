import { readFileSync } from 'node:fs';
import { vec3 } from 'wgpu-matrix';
import { describe, expect, it } from 'vitest';
import { animationSystem } from '../src/engine/animation/animationSystem.ts';
import { computeGlobals, computePalette, createRestPose, sampleClip } from '../src/engine/animation/pose.ts';
import { registerBasicShapes } from '../src/engine/assets/basicShapes.ts';
import { parseGlb } from '../src/engine/assets/gltfLoader.ts';
import type { MeshPrimitive } from '../src/engine/assets/model.ts';
import { ModelGenerators } from '../src/engine/assets/modelGenerators.ts';
import { World } from '../src/engine/ecs/world.ts';
import { ModelInstance, type ModelInstanceData } from '../src/engine/scene/components.ts';
import { Weather, weatherCycleSchema } from '../src/engine/weather/weather.ts';
import { readContent } from '../tools/lib/content.ts';
import { LEVELS } from './calmLevels.ts';

const generators = new ModelGenerators();
registerBasicShapes(generators);

const SHAPES: [name: string, params: object][] = [
  ['sphere', { radius: 2 }],
  ['box', { size: [1, 2, 3] }],
  ['plane', { size: [4, 2] }],
  ['cylinder', { radiusTop: 0.5, radiusBottom: 1, height: 2 }],
];

describe('基本形状', () => {
  it.each(SHAPES)('%s 的三角形朝向和法线一致，切线垂直于法线', (name, params) => {
    const [mesh] = generators.build(name, params).nodes[0].primitives;
    expect(countFlipped(mesh)).toBe(0);
    for (let i = 0; i < mesh.normals.length / 3; i++) {
      const tangent = mesh.tangents.subarray(i * 4, i * 4 + 3);
      expect(Math.abs(vec3.dot(tangent, mesh.normals.subarray(i * 3, i * 3 + 3)))).toBeLessThan(1e-3);
    }
  });

  it('参数写错会说是哪个生成器', () => {
    expect(() => generators.build('sphere', { radius: -1 })).toThrow('生成器 sphere 的参数有问题');
    expect(() => generators.build('ball', {})).toThrow('没有模型生成器 ball');
  });
});

function countFlipped({ positions, normals, indices }: MeshPrimitive): number {
  let flipped = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => positions.subarray(indices[i + k] * 3, indices[i + k] * 3 + 3));
    const face = vec3.cross(vec3.subtract(b, a), vec3.subtract(c, a));
    if (vec3.length(face) < 1e-9) continue;
    if (vec3.dot(face, normals.subarray(indices[i] * 3, indices[i] * 3 + 3)) <= 0) flipped++;
  }
  return flipped;
}

describe('glTF', async () => {
  const bytes = readFileSync(new URL('../public/assets/models/test_tentacle.glb', import.meta.url));
  const asset = await parseGlb(new Uint8Array(bytes), 'test_tentacle');

  it('读出多材质、骨骼和动画', () => {
    expect([...asset.materials.keys()]).toEqual(['shell', 'flesh']);
    expect(asset.skins[0].joints).toHaveLength(8);
    expect(asset.clips.get('sway')?.duration).toBeCloseTo(3);
  });

  it('静止姿态下蒙皮矩阵是单位阵，动画会改变它', () => {
    const pose = createRestPose(asset);
    const globals = new Float32Array(asset.nodes.length * 16);
    const palette = new Float32Array(8 * 16);
    computeGlobals(asset, pose, globals);
    computePalette(asset.skins[0], globals, palette);
    expect(palette[7 * 16 + 13]).toBeCloseTo(0);
    expect(palette[7 * 16]).toBeCloseTo(1);
    sampleClip(asset.clips.get('sway')!, 1, pose);
    computeGlobals(asset, pose, globals);
    computePalette(asset.skins[0], globals, palette);
    expect(palette[7 * 16]).toBeLessThan(0.999);
  });

  it('procedural 阶段改过的姿势下一帧会复原，不会累积', () => {
    const world = new World();
    const entity = world.create();
    const model: ModelInstanceData = {
      asset,
      pose: createRestPose(asset),
      restPose: createRestPose(asset),
      globals: new Float32Array(),
      previousGlobals: new Float32Array(),
      motion: 'new',
      primitives: [],
      lodGroups: [],
      palettes: [],
      seed: 0,
    };
    world.set(entity, ModelInstance, model);
    model.pose.translation[0] += 1;
    const weather = new Weather(readContent().load('weather/scald_cycle', weatherCycleSchema));
    animationSystem.update({ world, weather, dt: 0.1, levels: LEVELS, time: 0, alpha: 1 });
    expect(model.pose).toEqual(model.restPose);
  });
});
