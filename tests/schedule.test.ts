import { describe, expect, it } from 'vitest';
import { GraphBuffer, type GraphResource } from '../src/engine/graph/resources.ts';
import { schedule, type PassAccess } from '../src/engine/graph/schedule.ts';

const resource = (name: string): GraphResource => new GraphBuffer(name, 4);
const pass = (
  name: string,
  reads: GraphResource[],
  writes: GraphResource[],
  hasSideEffect = false,
): PassAccess => ({ name, reads: new Set(reads), writes: new Set(writes), hasSideEffect });

describe('schedule', () => {
  const [a, b, c] = ['a', 'b', 'c'].map(resource);

  it('剔除没人用的 pass，连同只为它服务的上游', () => {
    const passes = [
      pass('dead source', [], [a]),
      pass('dead', [a], [b]),
      pass('source', [], [c]),
      pass('show', [c], [], true),
    ];
    expect(schedule(passes).passes.map(({ name }) => name)).toEqual(['source', 'show']);
  });

  it('生命周期从第一次写到最后一次读', () => {
    const passes = [
      pass('1', [], [a]),
      pass('2', [a], [b]),
      pass('3', [b], [c]),
      pass('4', [a, c], [], true),
    ];
    const { lifetimes } = schedule(passes);
    expect(lifetimes.get(a)).toEqual({ first: 0, last: 3 });
    expect(lifetimes.get(b)).toEqual({ first: 1, last: 2 });
  });

  it('读了没写过的资源要报错', () => {
    expect(() => schedule([pass('bad', [a], [], true)])).toThrow('pass「bad」读了 a');
  });
});
