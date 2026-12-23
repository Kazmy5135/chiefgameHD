import { quat, vec3 } from 'wgpu-matrix';
import { describe, expect, it } from 'vitest';
import type { ModelAsset } from '../src/engine/assets/model.ts';
import { createRestPose } from '../src/engine/animation/pose.ts';
import { skeletonSystem } from '../src/engine/animation/animationSystem.ts';
import type { SystemContext } from '../src/engine/ecs/systems.ts';
import type { Entity } from '../src/engine/ecs/world.ts';
import { World } from '../src/engine/ecs/world.ts';
import { InstanceExtractor } from '../src/engine/render/instances.ts';
import type { RenderPrimitive } from '../src/engine/render/renderPrimitive.ts';
import type { Sphere } from '../src/engine/render/view.ts';
import {
  ModelInstance,
  SCENE_COMPONENTS,
  Transform,
  WorldMatrix,
  type ModelInstanceData,
} from '../src/engine/scene/components.ts';
import { EntityFactory } from '../src/engine/scene/entityFactory.ts';
import type { EntityConfig } from '../src/engine/scene/sceneConfig.ts';
import { transformSystem } from '../src/engine/scene/transformSystem.ts';
import { findGround, isSheltered, isSolid } from '../src/engine/scene/volumes.ts';
import { Weather, weatherCycleSchema } from '../src/engine/weather/weather.ts';
import { readContent } from '../tools/lib/content.ts';
import { LEVELS } from './calmLevels.ts';

const content = readContent();
const weather = new Weather(content.load('weather/scald_cycle', weatherCycleSchema));

function createScene(): {
  world: World;
  spawn: (config: Partial<EntityConfig>, parent?: Entity) => Entity;
  despawn: (entity: Entity) => void;
  late: () => void;
} {
  const world = new World();
  const factory = new EntityFactory(world, content);
  for (const component of SCENE_COMPONENTS) factory.registerComponent(component);
  const context: SystemContext = { world, weather, dt: 0, levels: LEVELS, time: 0, alpha: 1 };
  return {
    world,
    spawn: (config, parent) => factory.spawn({ components: {}, children: [], ...config }, parent),
    despawn: (entity) => factory.despawn(entity),
    late: () => {
      skeletonSystem.update(context);
      transformSystem.update(context);
    },
  };
}

/** 一根竖着的骨头，两端各一个节点，相距 2 米。 */
const ARM: ModelAsset = {
  name: 'arm',
  nodes: ['shoulder', 'hand'].map((name, i) => ({
    name,
    parent: i - 1,
    translation: [0, i * 2, 0],
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
    primitives: [],
  })),
  skins: [],
  clips: new Map(),
  materials: new Map(),
};

function armInstance(): ModelInstanceData {
  const matrices = (): Float32Array => new Float32Array(ARM.nodes.length * 16);
  return {
    asset: ARM,
    pose: createRestPose(ARM),
    restPose: createRestPose(ARM),
    globals: matrices(),
    previousGlobals: matrices(),
    motion: 'new',
    primitives: [],
    lodGroups: [],
    palettes: [],
    seed: 0,
  };
}

describe('挂在骨骼上的实体', () => {
  it('跟着那根骨头这一帧的姿势走', () => {
    const { world, spawn, late } = createScene();
    const body = spawn({ components: { Transform: { position: [5, 0, 0] } } });
    const arm = world.set(body, ModelInstance, armInstance());
    const lamp = spawn(
      { components: { Attachment: { node: 'hand' }, Transform: { position: [0, 1, 0] } } },
      body,
    );
    const at = (): number[] => [...world.require(lamp, WorldMatrix).current.slice(12, 15)];
    late();
    expect(at()).toEqual([5, 3, 0]);
    // 肩膀绕 Z 转 90 度，手臂倒向 -X
    arm.pose.rotation.set(quat.fromEuler(0, 0, Math.PI / 2, 'xyz'));
    late();
    expect(at().map((value) => Math.round(value * 1e4) / 1e4)).toEqual([2, 0, 0]);
  });

  it('骨头名字写错时列出有哪些', () => {
    const { world, spawn, late } = createScene();
    const body = spawn({});
    world.set(body, ModelInstance, armInstance());
    spawn({ name: '灯', components: { Attachment: { node: 'hnad' } } }, body);
    expect(late).toThrow('灯：模型 arm 没有节点 hnad，它有：shoulder、hand');
  });

  it('销毁父实体时一起消失', () => {
    const { world, spawn, despawn } = createScene();
    const body = spawn({ children: [{ components: {}, children: [{ components: {}, children: [] }] }] });
    expect(world.entities.size).toBe(3);
    despawn(body);
    expect(world.entities.size).toBe(0);
  });
});

describe('会不会动', () => {
  it('出现的第一帧不算动，之后动过一次就一直算会动', () => {
    const { world, spawn, late } = createScene();
    const crate = spawn({ components: { Transform: { position: [3, 0, 0] } } });
    world.set(crate, ModelInstance, armInstance());
    const extractor = new InstanceExtractor();
    const still = (): readonly Entity[] => extractor.extract(world).still;
    late();
    expect(world.require(crate, WorldMatrix).previous[12]).toBe(3);
    late();
    expect(still()).toEqual([crate]);
    world.require(crate, Transform).position[0] += 1;
    late();
    expect(still()).toEqual([]);
    late();
    expect(still()).toEqual([]);
  });

  it('没动的位置留着用；还没算过位置时不留，动起来以后每帧重算', () => {
    const { world, spawn, late } = createScene();
    const crate = spawn({ components: { Transform: { position: [3, 0, 0] } } });
    const mesh = { bounds: new Float32Array([0, 0, 0, 1]) };
    const box = { mesh, node: 0, material: {}, skinned: undefined } as unknown as RenderPrimitive;
    const lodGroups = [
      { node: 0, bounds: mesh.bounds, levels: [{ error: 0, primitives: [box] }], current: 0 },
    ];
    world.set(crate, ModelInstance, { ...armInstance(), lodGroups });
    const extractor = new InstanceExtractor();
    const placed = (): Sphere => extractor.extract(world).bounds.slice();
    placed();
    late();
    const still = placed();
    expect(still[0]).toBe(3);
    late();
    expect(placed()).toEqual(still);
    world.require(crate, Transform).position[0] = 7;
    late();
    expect(placed()[0]).toBe(7);
  });

  it('换了画的图元、少了实体，次序重新排', () => {
    const { world, spawn, despawn, late } = createScene();
    const primitive = (x: number, material: object): RenderPrimitive => {
      const mesh = { bounds: new Float32Array([x, 0, 0, 1]) };
      return { mesh, node: 0, material, skinned: undefined } as unknown as RenderPrimitive;
    };
    const [wood, iron] = [{}, {}];
    const [fine, coarse, lamp] = [primitive(1, wood), primitive(2, wood), primitive(3, iron)];
    const add = (...levels: RenderPrimitive[]): { entity: Entity; group: { current: number } } => {
      const group = {
        node: 0,
        bounds: fine.mesh.bounds,
        levels: levels.map((level) => ({ error: 0, primitives: [level] })),
        current: 0,
      };
      const entity = spawn({});
      world.set(entity, ModelInstance, { ...armInstance(), lodGroups: [group] });
      return { entity, group };
    };
    const [crate, light] = [add(fine, coarse), add(lamp)];
    late();
    const extractor = new InstanceExtractor();
    const centers = (): number[] => {
      const { batches, bounds } = extractor.extract(world);
      return batches.map(({ first }) => bounds[first * 4]);
    };
    expect(centers()).toEqual([1, 3]);
    crate.group.current = 1;
    expect(centers()).toEqual([2, 3]);
    despawn(crate.entity);
    expect(centers()).toEqual([3]);
    despawn(light.entity);
    expect(centers()).toEqual([]);
  });

  it('只有骨头在动也算会动', () => {
    const { world, spawn, late } = createScene();
    const arm = world.set(spawn({}), ModelInstance, armInstance());
    late();
    vec3.set(0, 3, 0, arm.pose.translation.subarray(3, 6));
    late();
    expect(new InstanceExtractor().extract(world).still).toEqual([]);
  });
});

describe('地面和遮雨', () => {
  const scene = createScene();
  const { world, spawn, late } = scene;
  const slab = (position: number[], size: number[], rotation = [0, 0, 0]): Entity =>
    spawn({ components: { Transform: { position, rotation }, Walkable: { size } } });
  const lower = slab([0, 0.9, 0], [4, 0.2, 4]);
  const upper = slab([0, 3.9, 0], [4, 0.2, 4]);
  slab([10, 1, 0], [4, 0.2, 4], [0, 0, 30]);
  spawn({
    components: { Transform: { position: [0, 2, 0], rotation: [0, 45, 0] }, Shelter: { size: [2, 4, 2] } },
  });
  late();

  it('取脚下最高的一层，头顶的栈道不算，台阶能跨上去', () => {
    expect(findGround(world, [1, 1.2, 1])?.height).toBeCloseTo(1);
    expect(findGround(world, [1, 0.7, 1])?.height).toBeCloseTo(1);
    expect(findGround(world, [1, 5, 1])?.height).toBeCloseTo(4);
    expect([1.2, 5].map((y) => findGround(world, [1, y, 1])?.entity)).toEqual([lower, upper]);
    expect(findGround(world, [1, 0, 1])).toBeUndefined();
    expect(findGround(world, [2.5, 5, 0])).toBeUndefined();
  });

  it('坡道给出倾斜的高度和法线', () => {
    const slope = Math.PI / 6;
    const hit = findGround(world, [11, 5, 0]);
    expect(hit?.height).toBeCloseTo(1 + Math.tan(slope) + 0.1 / Math.cos(slope));
    expect(hit?.normal[0]).toBeCloseTo(-Math.sin(slope));
    expect(hit?.normal[1]).toBeCloseTo(Math.cos(slope));
  });

  it('遮雨的盒子可以转角度', () => {
    expect(isSheltered(world, [1.3, 1, 0])).toBe(true);
    expect(isSheltered(world, [0.9, 1, 0.9])).toBe(false);
    expect(isSheltered(world, [0, 4.5, 0])).toBe(false);
  });

  it('走不进去的盒子和遮雨的盒子互不相干', () => {
    const scene = createScene();
    scene.spawn({ components: { Transform: { position: [5, 0, 0] }, Solid: { size: [1, 2, 1] } } });
    scene.late();
    expect(isSolid(scene.world, [5.4, 0.9, 0])).toBe(true);
    expect(isSolid(scene.world, [5.6, 0.9, 0])).toBe(false);
    expect(isSheltered(scene.world, [5, 0, 0])).toBe(false);
  });

  it('查过以后再挪动或添上的盒子，下次更新位置后就能查到', () => {
    const { world, spawn, late } = createScene();
    const box = (x: number): Entity =>
      spawn({ components: { Transform: { position: [x, 0, 0] }, Walkable: { size: [1, 1, 1] } } });
    const moved = box(0);
    late();
    expect(findGround(world, [0, 1, 0])?.entity).toBe(moved);

    world.get(moved, Transform)!.position[0] = 5;
    const added = box(9);
    late();
    expect([0, 5, 9].map((x) => findGround(world, [x, 1, 0])?.entity)).toEqual([undefined, moved, added]);
  });
});
