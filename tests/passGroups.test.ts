import { expect, test, vi } from 'vitest';
import type { BoundPipeline } from '../src/engine/gpu/pipelineCache.ts';
import type { Program } from '../src/engine/gpu/shaderLibrary.ts';
import type { UniformArena } from '../src/engine/gpu/uniformArena.ts';
import { PassGroups } from '../src/engine/graph/passGroups.ts';

// Node 里没有这两个类，认绑定值时要用
vi.stubGlobal('GPUSampler', function GPUSampler() {});
vi.stubGlobal('GPUBuffer', function GPUBuffer() {});

function setUp(): { groups: PassGroups; bound: BoundPipeline<GPUComputePipeline>; built: unknown[] } {
  const built: unknown[] = [];
  const createBindGroup = (desc: unknown): unknown => built[built.push(desc) - 1];
  const binding = { group: 1, space: '', access: 'read', type: 'sampler', isLoadOnly: false } as const;
  // 声明的先后和绑定号相反
  const bindings = [
    { ...binding, binding: 1, name: 'second' },
    { ...binding, binding: 0, name: 'first' },
  ];
  const program = { key: 'test', reflection: { bindings } } as unknown as Program;
  const bound = { program, groupLayouts: [{}, {}] } as unknown as BoundPipeline<GPUComputePipeline>;
  return { groups: new PassGroups({ createBindGroup } as never, {} as UniformArena), bound, built };
}

const sampler = (): GPUSampler => Object.create(GPUSampler.prototype) as GPUSampler;

test('绑的东西一样就用原来的组，换了才新建', () => {
  const { groups, bound, built } = setUp();
  const [a, b] = [sampler(), sampler()];
  const group = groups.acquire(bound, { first: a, second: b });
  groups.endFrame();
  expect(groups.acquire(bound, { second: b, first: a })).toBe(group);
  expect(groups.acquire(bound, { first: b, second: a })).not.toBe(group);
  expect(built).toHaveLength(2);
  expect(built[0]).toMatchObject({
    entries: [
      { binding: 0, resource: a },
      { binding: 1, resource: b },
    ],
  });
});

test('很久没用的组会丢掉', () => {
  const { groups, bound, built } = setUp();
  const values = { first: sampler(), second: sampler() };
  groups.acquire(bound, values);
  for (let i = 0; i < 240; i++) groups.endFrame();
  groups.acquire(bound, values);
  expect(built).toHaveLength(2);
});
