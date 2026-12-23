import { describe, expect, it } from 'vitest';
import { createRestPose } from '../../src/engine/animation/pose.ts';
import type { ModelAsset } from '../../src/engine/assets/model.ts';
import { BodyPlans } from '../../src/plugins/creatures/bridge/bodyPlans.ts';
import { vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { fitSkeleton, mapModel, modelMapSchema } from '../../src/plugins/creatures/rig/modelMap.ts';
import { Pose } from '../../src/plugins/creatures/rig/pose.ts';
import { Retarget } from '../../src/plugins/creatures/rig/retarget.ts';
import { Rig } from '../../src/plugins/creatures/rig/rig.ts';
import { rigSchema } from '../../src/plugins/creatures/rig/rigSchema.ts';
import { Skeleton } from '../../src/plugins/creatures/rig/skeleton.ts';
import { readContent } from '../../tools/lib/content.ts';

type Entry = readonly [name: string, parent: number, translation: number[], rotation?: number[]];

function model(name: string, entries: readonly Entry[]): ModelAsset {
  const nodes = entries.map(([node, parent, translation, rotation = [0, 0, 0, 1]]) => ({
    name: node,
    parent,
    translation,
    rotation,
    scale: [1, 1, 1],
    primitives: [],
  }));
  return { name, nodes, skins: [], clips: new Map(), materials: new Map() } as unknown as ModelAsset;
}

/** 一节筒身能沿 +Z 拉开，上面挂一条能弯的胳膊，底下一扇门。 */
const reference = model('怪', [
  ['root', -1, [0, 0, 0]],
  ['ring', 0, [0, 2, 1]],
  ['arm', 1, [0, 0, 1]],
  ['hand', 2, [0, 0, 1]],
  ['hatch', 0, [0, 1, 0.5]],
]);
const config = rigSchema.parse({
  springs: { default: { frequency: 4, damping: 1 } },
  dofs: {
    'ring.gap': { bone: 'ring', move: [0, 0, 1], range: [0, 1], spring: 'default' },
    'arm.pitch': { bone: 'arm', rotate: [1, 0, 0], range: [-90, 90], spring: 'default' },
    'hatch.open': { bone: 'hatch', rotate: [-1, 0, 0], range: [0, 90], spring: 'default' },
  },
});
/** 正式模型：静止时筒身拉开 0.5、胳膊垂着，胳膊更长，骨头换了名字、自己还带朝向。 */
const formal = model('正式', [
  ['wrapper', -1, [0, 0, 0]],
  ['shell', 0, [0, 2, 1.5]],
  ['upper', 1, [0, 0, 1], [1, 0, 0, 0]],
  ['palm', 2, [0, 1.5, 0]],
  ['nail', 3, [0, 0.2, 0]],
  ['lid', 0, [0, 1, -0.5]],
]);
const map = modelMapSchema.parse({
  note: '',
  gltf: '正式',
  rest: { 'ring.gap': 0.5, 'arm.pitch': 90 },
  bones: { shell: 'ring', upper: 'arm', palm: 'hand', lid: 'hatch' },
  carried: ['lid'],
});

const base = new Rig(config, new Skeleton(reference));
const nodes = mapModel(base, formal, map);
const rig = new Rig(config, new Skeleton(fitSkeleton(reference, base, nodes)));

/** 通道写成这些值时，模型各节点在哪。 */
function drawn(channels: Record<string, number>): Record<string, number[]> {
  const values = new Float64Array(rig.channels.size);
  for (const [name, value] of Object.entries(channels)) values[rig.channels.indexOf(name)] = value;
  const pose = new Pose(rig.skeleton);
  rig.apply(values, new Float64Array(rig.channels.size), pose);
  pose.updateWorld();
  const out = createRestPose(formal);
  new Retarget(formal, nodes, rig.skeleton).write(pose, out);
  const moved = formal.nodes.map((node, i) => ({
    ...node,
    translation: out.translation.subarray(i * 3, i * 3 + 3),
    rotation: out.rotation.subarray(i * 4, i * 4 + 4),
  }));
  const { names, bindPosition } = new Skeleton({ name: '', nodes: moved });
  return Object.fromEntries(names.map((name, i) => [name, bindPosition[i]]));
}

const expectNear = (actual: number[], expected: number[]): void =>
  expect(vec3.distance(actual, expected)).toBeLessThan(1e-5);

describe('骨架对照', () => {
  it('怪物摆成模型静止的样子时，模型一点不动', () => {
    const rest = new Skeleton(formal);
    const now = drawn({ 'ring.gap': 0.5, 'arm.pitch': 90 });
    rest.names.forEach((name, i) => expectNear(now[name], rest.bindPosition[i]));
  });

  it('通道归零：筒身合拢、胳膊伸直，胳膊的长短照模型', () => {
    const now = drawn({});
    expectNear(now.shell, [0, 2, 1]);
    expectNear(now.palm, [0, 2, 3.5]);
    expectNear(now.nail, [0, 2, 3.7]);
    expect(rig.skeleton.offset[rig.skeleton.indexOf('hand')][2]).toBeCloseTo(1.5);
  });

  it('挂着的盖子绕怪物的铰链转，不改怪物的铰链', () => {
    expectNear(rig.skeleton.bindPosition[rig.skeleton.indexOf('hatch')], [0, 1, 0.5]);
    expectNear(drawn({ 'hatch.open': 90 }).lid, [0, 0, 0.5]);
  });

  it('只学转动的，位置跟着自己的父骨头', () => {
    const turning = mapModel(base, formal, { ...map, turnOnly: ['palm'] });
    expect(turning.find(({ name }) => name === 'palm')!.link).toBe('turnOnly');
    const kept = new Skeleton(fitSkeleton(reference, base, turning));
    expect(kept.offset[kept.indexOf('hand')][2]).toBeCloseTo(1);
  });

  it('对照表写错怪物骨头时说清楚', () => {
    expect(() => mapModel(base, formal, { ...map, bones: { shell: 'rign' } })).toThrow('模型里没有骨头 rign');
  });

  it('写了对照表，却和身上的正式模型对不上，说清楚两边各是什么', () => {
    const plans = new BodyPlans(readContent());
    const wearing = (name: string): ModelAsset => ({ ...formal, name });
    const fit = (name: string) => () => plans.fit('creatures/old_boiler', [wearing(name)]);
    expect(fit('models/_local/old_drum.glb')).toThrow('对照表写的是 models/old_drum.glb');
    // 方块骨架不用对照
    expect(() => plans.fit('creatures/old_boiler', [])).not.toThrow();
  });
});
