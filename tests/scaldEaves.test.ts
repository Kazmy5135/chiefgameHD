import { mat4, vec3, type Mat4 } from 'wgpu-matrix';
import { describe, expect, it } from 'vitest';
import { World, type Entity } from '../src/engine/ecs/world.ts';
import { Model, Name, Parent, SCENE_COMPONENTS, Transform } from '../src/engine/scene/components.ts';
import { EntityFactory } from '../src/engine/scene/entityFactory.ts';
import { sceneConfig } from '../src/engine/scene/sceneConfig.ts';
import { Emitter, FogBank } from '../src/plugins/vfx/emitters/components.ts';
import { Slot } from '../src/plugins/world/components.ts';
import { readContent } from '../tools/lib/content.ts';

const content = readContent();

function spawnScene(name: string): World {
  const world = new World();
  const factory = new EntityFactory(world, content);
  for (const component of [...SCENE_COMPONENTS, Emitter, FogBank, Slot]) factory.registerComponent(component);
  for (const entity of content.load(`scenes/${name}`, sceneConfig).entities) factory.spawn(entity);
  return world;
}

function worldMatrix(world: World, entity: Entity): Mat4 {
  const { position, rotation, scale } = world.require(entity, Transform);
  const local = mat4.scale(mat4.multiply(mat4.translation(position), mat4.fromQuat(rotation)), scale);
  const parent = world.get(entity, Parent);
  return parent === undefined ? local : mat4.multiply(worldMatrix(world, parent), local);
}

/** 名字 → 顶层部件的世界坐标。 */
function placements(world: World): Map<string, number[]> {
  return new Map(
    [...world.query(Name, Model)]
      .filter(([entity]) => world.get(entity, Parent) === undefined)
      .map(([entity, name]) => [
        name,
        [...worldMatrix(world, entity)].map((value) => Number(value.toFixed(3))),
      ]),
  );
}

function positionOf(world: World, name: string): number[] {
  const found = [...world.query(Name)].filter(([, label]) => label === name);
  expect(found, name).toHaveLength(1);
  return [...vec3.transformMat4([0, 0, 0], worldMatrix(world, found[0][0]))];
}

/** 效果图目录里灰模有、正式场景故意不要的示意物。 */
const OMITTED = ['fords'];

describe('沸雨檐城', () => {
  const world = spawnScene('scald_eaves');

  it('每个部件都和灰模摆在同一处，轮廓才对得上效果图', () => {
    const placed = placements(world);
    for (const [name, matrix] of placements(spawnScene('scald_blockout'))) {
      if (!OMITTED.includes(name)) expect(placed.get(name), name).toEqual(matrix);
    }
  });

  it.each([
    // DESIGN 2.5 给的世界坐标
    ['pipe_mouth_low', [10.8, 1.0, -23.3]],
    ['pipe_mouth_high', [11.2, 1.65, -25.2]],
    ['hoop_hook', [15.8, 6.4, -28]],
  ])('%s 在设定给的位置', (name, expected) => {
    positionOf(world, name).forEach((value, axis) =>
      expect(Math.abs(value - expected[axis])).toBeLessThan(0.15),
    );
  });
});
