import { mat4, vec4 } from 'wgpu-matrix';
import { describe, expect, it } from 'vitest';
import { Clock, FIXED_STEP } from '../src/engine/core/clock.ts';
import { Random } from '../src/engine/core/random.ts';
import { defineRuntimeComponent, World, type Entity } from '../src/engine/ecs/world.ts';
import { computeCascades } from '../src/engine/render/sunCascades.ts';
import { Frustum, lookAt, perspective } from '../src/engine/render/view.ts';

describe('Clock', () => {
  it('不管帧率多少，走的固定步总数一样', () => {
    const run = (rate: number): number => {
      const clock = new Clock();
      let steps = 0;
      for (let i = 0; i < rate * 2; i++) steps += clock.advance(1 / rate);
      return steps;
    };
    expect(run(30)).toBe(120);
    expect(Math.abs(run(144) - 120)).toBeLessThanOrEqual(1);
  });

  it('长时间卡顿后不会疯狂补步', () => {
    expect(new Clock().advance(10)).toBe(2);
  });

  it('推进一个固定步时画面正好落在这一步上', () => {
    const clock = new Clock();
    clock.advance(FIXED_STEP);
    expect(clock.time).toBeCloseTo(FIXED_STEP);
  });
});

describe('Random', () => {
  it('同种子同序列，范围在 0–1', () => {
    const [a, b] = [new Random(7), new Random(7)];
    const values = Array.from({ length: 1000 }, () => a.next());
    expect(values).toEqual(Array.from({ length: 1000 }, () => b.next()));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
  });

  it('重置后自己和派生的序列都从头开始', () => {
    const random = new Random(7);
    const child = random.fork();
    const draw = (): number[] => [random.next(), child.next(), child.fork().next()];
    const first = draw();
    random.reset();
    random.fork();
    expect(draw()).toEqual(first);
  });
});

describe('World', () => {
  const Health = defineRuntimeComponent<number>('Health');
  const Wet = defineRuntimeComponent<boolean>('Wet');

  it('query 只给出组件齐全的实体，销毁后不再出现', () => {
    const world = new World();
    const [crab, lamp] = [world.create(), world.create()];
    world.set(crab, Health, 10);
    world.set(crab, Wet, false);
    world.set(lamp, Wet, true);
    expect([...world.query(Wet, Health)]).toEqual([[crab, false, 10]]);
    world.destroy(crab);
    expect([...world.query(Health)]).toEqual([]);
  });

  it('移走的组件占的显存攒着，引擎说可以了再还，只还一次', () => {
    const released: string[] = [];
    const Skin = defineRuntimeComponent<string>('Skin', (name) => released.push(name));
    const world = new World();
    const wear = (name: string): Entity => {
      const entity = world.create();
      world.set(entity, Skin, name);
      return entity;
    };
    world.destroy(wear('销毁'));
    world.remove(wear('移除'), Skin);
    wear('清空');
    world.clear();
    expect(released).toEqual([]);
    world.releaseRemoved();
    world.releaseRemoved();
    expect(released).toEqual(['销毁', '移除', '清空']);
  });
});

describe('视角', () => {
  const view = lookAt([0, 2, 10], [0, 2, 0]);
  const projection = perspective(Math.PI / 3, 16 / 9, 0.1);
  const project = (matrix: Float32Array, point: number[]): number[] => {
    const [x, y, z, w] = vec4.transformMat4([...point, 1], matrix);
    return [x / w, y / w, z / w];
  };

  it('反向深度：近平面 1，越远越接近 0', () => {
    const matrix = mat4.multiply(projection, view) as Float32Array;
    expect(project(matrix, [0, 2, 9.9])[2]).toBeCloseTo(1, 4);
    expect(project(matrix, [0, 2, -9990])[2]).toBeCloseTo(0, 4);
  });

  it('视锥剔除', () => {
    const frustum = new Frustum(mat4.multiply(projection, view));
    expect(frustum.intersects([0, 2, 0, 1])).toBe(true);
    expect(frustum.intersects([0, 2, 20, 1])).toBe(false);
    expect(frustum.intersects([50, 2, 0, 1])).toBe(false);
    expect(frustum.intersects([0, 2, 10.5, 1])).toBe(true);
  });

  it('每级阴影都包住自己那段视锥', () => {
    const camera = { position: [0, 2, 10], view, projection };
    const inverse = mat4.inverse(mat4.multiply(projection, view)) as Float32Array;
    let near = 0.1;
    for (const { matrix, split } of computeCascades(camera, [0.6, 0.5, -0.6], 1024)) {
      for (const distance of [near, split]) {
        for (const [x, y] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ]) {
          const corner = project(inverse, [x, y, 0.1 / distance]);
          for (const value of project(matrix as Float32Array, corner).slice(0, 2)) {
            expect(Math.abs(value)).toBeLessThanOrEqual(1.01);
          }
          const depth = project(matrix as Float32Array, corner)[2];
          expect(depth).toBeGreaterThanOrEqual(0);
          expect(depth).toBeLessThanOrEqual(1);
        }
      }
      near = split;
    }
  });
});
