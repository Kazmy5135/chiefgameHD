import { expect, test } from 'vitest';
import { ownerOf, slicesOf, totalBy, workOf, type CpuProfile, type Slice } from '../tools/lib/cpuProfile.ts';

const SITE = 'http://127.0.0.1:5173/src';
const frame = (functionName: string, file?: string): Slice['stack'][number] => ({
  functionName,
  url: file === undefined ? '' : `${SITE}/${file}`,
});
const slice = (...stack: Slice['stack']): Slice => ({ ms: 1, stack });

test('引擎替插件干的活算插件的', () => {
  const mirror = slice(
    frame('setVertexBuffer'),
    frame('draw', 'engine/render/sceneRenderer.ts'),
    frame('drawMirror', 'plugins/water-rain/water/waterSurface.ts'),
    frame('render', 'engine/render/renderer.ts'),
  );
  expect(ownerOf(mirror)).toBe('water-rain');
  expect(workOf(mirror)).toBe('water-rain 用 engine/render');
});

test('按目录说在做什么，回收内存单列', () => {
  const step = frame('step', 'plugins/creatures/creature/creature.ts');
  expect(workOf(slice(step))).toBe('creatures/creature');
  expect(workOf(slice(frame('cull', 'engine/render/sceneRenderer.ts')))).toBe('engine/render');
  expect(workOf(slice(frame('(garbage collector)'), step))).toBe('回收内存');
});

test('采样还原成一段段时间，加起来等于总时长', () => {
  const node = (id: number, functionName: string, children: number[] = []): CpuProfile['nodes'][number] => ({
    id,
    children,
    callFrame: { functionName, url: '' },
  });
  const slices = slicesOf({
    nodes: [node(1, '(root)', [2, 3]), node(2, 'a'), node(3, 'b')],
    samples: [2, 3, 2],
    timeDeltas: [0, 1000, 2000, 3000],
  });
  expect(totalBy(slices, ({ stack }) => stack[0].functionName)).toEqual([
    ['a', 4],
    ['b', 2],
  ]);
  expect(slices[0].stack.map(({ functionName }) => functionName)).toEqual(['a', '(root)']);
});
