import { mat4, vec3 } from 'wgpu-matrix';
import { beforeAll, describe, expect, test } from 'vitest';
import { Random, type MeshPrimitive, type ModelAsset, type Triple } from '#engine';
import { buildBvh } from '../../src/plugins/lighting-gi/trace/bvhBuilder.ts';
import {
  INSTANCE_WORDS,
  LEFT_CHILD,
  NODE_WORDS,
  RIGHT_CHILD,
  UNREACHABLE,
  isLeaf,
  leafCount,
  leafFirst,
} from '../../src/plugins/lighting-gi/trace/format.ts';
import { buildGeometry } from '../../src/plugins/lighting-gi/trace/geometryBuild.ts';
import type { BuildGeometry } from '../../src/plugins/lighting-gi/trace/geometryWorkers.ts';
import { geometryReady } from '../../src/plugins/lighting-gi/trace/modelGeometry.ts';
import { TraceScene, type TraceSceneOptions } from '../../src/plugins/lighting-gi/trace/traceScene.ts';
import { findClosedTriangles } from '../../src/plugins/lighting-gi/trace/triangles.ts';
import { CpuTracer, intersectTriangle, normalize, subtract, type Vector } from './support/cpuTracer.ts';
import { FakeSource, GREY, box, domeSheet, model, node, sphere } from './support/shapes.ts';

beforeAll(() => geometryReady);

const EXACT = { proxyError: 0 };
/** 不开 Worker，当场建好。 */
const buildNow: BuildGeometry = (asset, options) => Promise.resolve(buildGeometry(asset, options));

async function openScene(source: FakeSource, options: TraceSceneOptions = EXACT): Promise<TraceScene> {
  const scene = new TraceScene(options, buildNow);
  await scene.prepare(source);
  scene.update(source);
  return scene;
}

function randomVector(random: Random, size: number): Triple {
  return [random.range(-size, size), random.range(-size, size), random.range(-size, size)];
}

/** 世界空间的三角形：一个顶点和两条边。 */
type Triangle = readonly [corner: Vector, edgeB: Vector, edgeC: Vector];

function worldTriangles(source: FakeSource): Triangle[] {
  const triangles: Triangle[] = [];
  for (const { model: asset, world } of source.models()) {
    for (const { positions, indices } of asset.nodes.flatMap(({ primitives }) => primitives)) {
      const corner = (i: number): Vector => {
        const at = indices[i] * 3;
        return [...vec3.transformMat4(positions.subarray(at, at + 3), world)] as unknown as Vector;
      };
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)];
        triangles.push([a, subtract(b, a), subtract(c, a)]);
      }
    }
  }
  return triangles;
}

/** 不用任何加速结构，逐个三角形求最近交点。 */
function bruteForce(triangles: readonly Triangle[], origin: Vector, direction: Vector): number | undefined {
  let nearest: number | undefined;
  for (const [corner, edgeB, edgeC] of triangles) {
    const t = intersectTriangle(corner, edgeB, edgeC, origin, direction);
    if (t !== undefined && t >= 0 && (nearest === undefined || t < nearest)) nearest = t;
  }
  return nearest;
}

function expectSameHits(source: FakeSource, scene: TraceScene, random: Random, rays: number): void {
  const tracer = new CpuTracer(scene);
  const triangles = worldTriangles(source);
  let hits = 0;
  for (let i = 0; i < rays; i++) {
    const origin = randomVector(random, 12);
    const direction = normalize(subtract(randomVector(random, 6), origin));
    const expected = bruteForce(triangles, origin, direction);
    const actual = tracer.closest(origin, direction)?.distance;
    if (expected === undefined) expect(actual).toBeUndefined();
    else {
      hits++;
      expect(actual).toBeCloseTo(expected, 3);
    }
  }
  expect(hits).toBeGreaterThan(rays / 10);
}

describe('BVH 构建', () => {
  test('每个图元恰好出现一次，盒子包住它，深度不超过上限', () => {
    const random = new Random(1);
    // 大小相差悬殊、大量重叠，最容易把树建歪
    const boxes = Array.from({ length: 3000 }, (_, i) => {
      const center = randomVector(random, i % 7 === 0 ? 0.001 : 50);
      const size = i % 5 === 0 ? 40 : 0.1;
      return [...center.map((c) => c - size), ...center.map((c) => c + size)];
    });
    const bounds = new Float32Array(boxes.flat());
    const { nodes, order } = buildBvh(bounds, { leafSize: 4, maxDepth: 14 });
    const floats = new Float32Array(nodes.buffer);
    const seen = new Uint8Array(boxes.length);

    const visit = (index: number, depth: number): void => {
      expect(depth).toBeLessThanOrEqual(14);
      for (const [slot, at] of [
        [LEFT_CHILD, 0],
        [RIGHT_CHILD, 8],
      ]) {
        const base = index * NODE_WORDS;
        if (floats[base + at] === UNREACHABLE) continue;
        const reference = nodes[base + slot];
        if (!isLeaf(reference)) {
          visit(reference, depth + 1);
          continue;
        }
        for (let i = leafFirst(reference); i < leafFirst(reference) + leafCount(reference); i++) {
          seen[order[i]]++;
          for (let axis = 0; axis < 3; axis++) {
            expect(floats[base + at + axis]).toBeLessThanOrEqual(bounds[order[i] * 6 + axis]);
            expect(floats[base + at + 4 + axis]).toBeGreaterThanOrEqual(bounds[order[i] * 6 + 3 + axis]);
          }
        }
      }
    };
    visit(0, 1);
    expect(seen.every((count) => count === 1)).toBe(true);
  });

  test('只有一个图元、全部重合时也能建', () => {
    expect(buildBvh(new Float32Array([0, 0, 0, 1, 1, 1]), { leafSize: 1, maxDepth: 4 }).nodes).toHaveLength(
      16,
    );
    const same = new Float32Array(Array.from({ length: 100 }, () => [0, 0, 0, 1, 1, 1]).flat());
    expect(buildBvh(same, { leafSize: 1, maxDepth: 10 }).order).toHaveLength(100);
  });
});

/** 二十个球依次摆到这几步的位置，最后一步按切镜头处理，返回顶层树和实例。 */
async function runThrough(steps: readonly number[]): Promise<Uint32Array> {
  const random = new Random(5);
  const source = new FakeSource();
  const asset = model('ball', sphere(0.5));
  const balls = Array.from({ length: 20 }, () => ({
    key: source.add(asset, mat4.identity()),
    speed: randomVector(random, 2),
  }));
  const scene = await openScene(source);
  steps.forEach((step, i) => {
    for (const { key, speed } of balls) source.move(key, mat4.translation(vec3.mulScalar(speed, step)));
    scene.update(source, i === steps.length - 1);
  });
  return scene.nodes.words.slice(0, scene.nodes.length);
}

describe('光追场景', () => {
  test('两级 BVH 和逐三角形求交结果一致，含旋转、非等比缩放和镜像', async () => {
    const random = new Random(2);
    const source = new FakeSource();
    const assets = [
      model('box', box([2, 0.03, 3])),
      model('ball', sphere(1)),
      model('dome', domeSheet(2, 1.5)),
    ];
    for (let i = 0; i < 24; i++) {
      const world = mat4.translation(randomVector(random, 8));
      mat4.rotate(world, randomVector(random, 1), random.range(0, 6), world);
      mat4.scale(world, [random.range(0.3, 2), random.range(0.3, 2), i % 3 === 0 ? -1 : 1], world);
      source.add(assets[i % 3], world);
    }
    const scene = await openScene(source);
    expectSameHits(source, scene, random, 250);
  });

  test('会动的实例逐帧更新，底层数据不重传', async () => {
    const random = new Random(3);
    const source = new FakeSource();
    source.add(model('floor', box([20, 0.1, 20])));
    const monster = source.add(model('monster', sphere(1)), mat4.translation([0, 2, 0]));
    const scene = await openScene(source);
    const triangleWords = scene.triangles.length;
    scene.triangles.dirty = { from: Infinity, to: 0 };
    for (let step = 1; step <= 4; step++) {
      source.move(monster, mat4.translation([step * 1.5, 2 + step, -step]));
      scene.update(source);
      expectSameHits(source, scene, random, 120);
    }
    expect(scene.triangles.length).toBe(triangleWords);
    expect(scene.triangles.dirty.to).toBe(0);
  });

  test('很多东西各动各的，只更新盒子也打得准；越散越远也不会漏', async () => {
    const random = new Random(4);
    const source = new FakeSource();
    const asset = model('ball', sphere(1.2));
    const paths = Array.from({ length: 40 }, () => ({
      key: source.add(asset, mat4.identity()),
      from: randomVector(random, 1),
      speed: randomVector(random, 1),
    }));
    const scene = await openScene(source);
    for (let step = 0; step < 6; step++) {
      for (const { key, from, speed } of paths)
        source.move(key, mat4.translation(vec3.addScaled(from, speed, step)));
      scene.update(source);
      expectSameHits(source, scene, random, 150);
    }
  });

  test('切镜头那一帧的树只和当下的场景有关，截图才能重现', async () => {
    expect(await runThrough([1, 5, 9, 3])).toEqual(await runThrough([7, 3]));
  });

  test('还没建好的模型先不参与，建好后自己出现；开始动时先留着原来的样子', async () => {
    const source = new FakeSource();
    const asset = model('wall', box([4, 4, 0.05]));
    const wall = source.add(asset);
    const scene = new TraceScene(EXACT, buildNow);
    const hit = (): number | undefined => new CpuTracer(scene).closest([0, 0, -5], [0, 0, 1])?.distance;
    scene.update(source);
    expect(hit()).toBeUndefined();
    await scene.prepare(source);
    scene.update(source);
    expect(hit()).toBeCloseTo(4.975, 4);

    const pose = Float32Array.from(mat4.translation([0, 0, 1]));
    source.traced.set(wall, { ...source.traced.get(wall)!, pose });
    scene.update(source);
    expect(hit()).toBeCloseTo(4.975, 4);
    await scene.prepare(source);
    scene.update(source);
    expect(hit()).toBeCloseTo(5.975, 4);
  });

  test('移走的模型不再挡光', async () => {
    const source = new FakeSource();
    const wall = source.add(model('wall', box([4, 4, 0.05])));
    const scene = await openScene(source);
    expect(new CpuTracer(scene).closest([0, 0, -5], [0, 0, 1])?.distance).toBeCloseTo(4.975, 4);
    source.traced.delete(wall);
    scene.update(source);
    expect(new CpuTracer(scene).closest([0, 0, -5], [0, 0, 1])).toBeUndefined();
  });

  test('三厘米厚、切得很碎的铁皮，光从接缝里漏不过去', async () => {
    const random = new Random(4);
    const source = new FakeSource();
    source.add(model('dome', domeSheet(9.5, 5.6, 64)), mat4.rotationY(0.37));
    const plates = Array.from({ length: 9 }, (_, i): MeshPrimitive => box([1, 0.03, 6], [i - 4, -1, 0]));
    source.add(model('roof', ...plates), mat4.rotationX(0.24));
    const scene = await openScene(source, { proxyError: 0.01 });
    const tracer = new CpuTracer(scene);
    for (let i = 0; i < 3000; i++) {
      const target = tessellationPoint(random);
      const direction = normalize(subtract(target, [0.1, -0.4, 0.2]));
      expect(tracer.closest([0.1, -0.4, 0.2], direction)).toBeDefined();
    }
  });

  test('同一个模型可以配不同的表面，自发光标记写进材质表', async () => {
    const lamp = { ...GREY, emissive: [900, 500, 100] as Triple, emissiveIsLit: true };
    const source = new FakeSource();
    const asset = model('a', box([1, 1, 1]));
    source.add(asset);
    source.add(asset, mat4.translation([3, 0, 0]), { surfaces: new Map([['default', lamp]]) });
    const scene = await openScene(source);
    const table = new Float32Array(scene.materials.words.buffer);
    expect([...table.slice(0, 7)]).toEqual([0.5, 0.5, 0.5, 1, 0, 0, 0]);
    expect([...table.slice(11, 15)]).toEqual([0, 900, 500, 100]);
  });

  test('没列出表面的材质（半透明）光线直接穿过', async () => {
    const source = new FakeSource();
    const pane = box([4, 4, 0.05], [0, 0, -2], 'glass');
    source.add(model('window', pane, box([4, 4, 0.05])));
    const scene = await openScene(source);
    expect(new CpuTracer(scene).closest([0, 0, -5], [0, 0, 1])?.distance).toBeCloseTo(4.975, 4);
  });
});

describe('蒙皮模型', () => {
  test('三角形跟着主骨头走', async () => {
    const asset = twoBoneModel();
    const source = new FakeSource();
    const key = source.add(asset, mat4.identity(), { pose: poseAt(1) });
    const scene = await openScene(source);
    const down = (x: number): number | undefined => distanceDown(scene, x);
    expect(down(-2)).toBeCloseTo(9.5, 4);
    expect(down(2)).toBeCloseTo(9.5, 4);

    source.traced.set(key, { ...source.traced.get(key)!, pose: poseAt(4) });
    scene.update(source);
    expect(down(-2)).toBeCloseTo(9.5, 4);
    expect(down(2)).toBeCloseTo(6.5, 4);
  });

  test('由命中认得出是哪个模型的哪根骨头', async () => {
    const source = new FakeSource();
    source.add(twoBoneModel(), mat4.identity(), { pose: poseAt(1) });
    const scene = await openScene(source);
    const { triangle, instance } = new CpuTracer(scene).closest([2, 10, 0], [0, -1, 0])!;
    const root = scene.instances.words[instance * INSTANCE_WORDS + 12];
    expect(scene.describe(root, triangle)).toBe('two bones 的 骨头 1，材质 default');
  });

  test.each([NaN, Infinity, 1e20])('一根骨头算成 %d：只少它那一块，算好了就回来', async (broken) => {
    const source = new FakeSource();
    const key = source.add(twoBoneModel(), mat4.identity(), { pose: poseAt(broken) });
    const scene = await openScene(source);
    expect(distanceDown(scene, -2)).toBeCloseTo(9.5, 4);
    expect(distanceDown(scene, 2)).toBeUndefined();

    source.traced.set(key, { ...source.traced.get(key)!, pose: poseAt(1) });
    scene.update(source);
    expect(distanceDown(scene, 2)).toBeCloseTo(9.5, 4);
  });
});

test('分得清实心体和单层薄片', () => {
  const soup = ({ positions, indices }: MeshPrimitive): Float32Array =>
    new Float32Array([...indices].flatMap((vertex) => [...positions.subarray(vertex * 3, vertex * 3 + 3)]));
  expect(findClosedTriangles(soup(box([1, 0.03, 1]))).every((closed) => closed === 1)).toBe(true);
  expect(findClosedTriangles(soup(sphere(1))).every((closed) => closed === 1)).toBe(true);
  expect(findClosedTriangles(soup(domeSheet(3, 2))).every((closed) => closed === 0)).toBe(true);
});

/** 穹顶上的一个顶点或一条边上的点，最容易漏的地方。 */
function tessellationPoint(random: Random): Vector {
  const angle = (Math.floor(random.next() * 64) / 64) * 2 * Math.PI + 0.37;
  const lift = random.range(0.05, 1.5);
  return [
    Math.cos(angle) * Math.cos(lift) * 9.5,
    Math.sin(lift) * 5.6,
    -Math.sin(angle) * Math.cos(lift) * 9.5,
  ];
}

/** 左右两个方块，分别绑在两根骨头上；第二根骨头的绑定位置在 y = 1。 */
/** twoBoneModel 的姿态，第二根骨头在这个高度。 */
function poseAt(height: number): Float32Array {
  const pose = [mat4.identity(), mat4.translation([0, height, 0]), mat4.identity()];
  return new Float32Array(pose.flatMap((matrix) => [...matrix]));
}

function distanceDown(scene: TraceScene, x: number): number | undefined {
  return new CpuTracer(scene).closest([x, 10, 0], [0, -1, 0])?.distance;
}

function twoBoneModel(): ModelAsset {
  const bind = (primitive: MeshPrimitive, joint: number): MeshPrimitive => {
    const count = primitive.positions.length / 3;
    const joints = new Uint16Array(count * 4);
    const weights = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      joints[i * 4] = joint;
      weights[i * 4] = 1;
    }
    return { ...primitive, joints, weights };
  };
  const mesh = node({
    primitives: [bind(box([1, 1, 1], [-2, 0, 0]), 0), bind(box([1, 1, 1], [2, 0, 0]), 1)],
    skin: 0,
  });
  const inverseBindMatrices = new Float32Array([...mat4.identity(), ...mat4.translation([0, -1, 0])]);
  return {
    name: 'two bones',
    nodes: [node(), node({ parent: 0, translation: [0, 1, 0] }), mesh],
    skins: [{ joints: [0, 1], inverseBindMatrices }],
    materials: new Map(),
    clips: new Map(),
  };
}
