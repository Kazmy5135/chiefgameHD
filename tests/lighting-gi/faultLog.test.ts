import { expect, test } from 'vitest';
import { describeFaults } from '../../src/plugins/lighting-gi/probes/faultLog.ts';

/** 两条记录的位置，每条：打中的位置、离探针多远、根节点的记号、三角形、原因。 */
function logOf(count: number, ...entries: readonly (readonly number[])[]): ArrayBuffer {
  const log = new ArrayBuffer(16 + 2 * 32);
  new Uint32Array(log, 0, 1)[0] = count;
  entries.forEach((entry, i) => new Float32Array(log, 16 + i * 32, 7).set(entry));
  return log;
}

const describeHit = (root: number, triangle: number): string => `${root} 号的 ${triangle}`;

test('没有算坏的就什么都不说', () => {
  expect(describeFaults(logOf(0), describeHit)).toEqual([]);
});

test('说得出打中了谁、坏在哪；放不下的只计数', () => {
  const lines = describeFaults(logOf(9, [1, 2, 3, 0.5, -8, 41, -1], [0, 0, 0, 2, -1, 0, 70000]), describeHit);
  expect(lines).toHaveLength(3);
  expect(lines[0]).toContain('9 条');
  expect(lines[1]).toBe('法线算成了非数：打中 7 号的 41，三角形 41，在 (1.00, 2.00, 3.00)，离探针 0.50 米');
  expect(lines[2]).toContain('亮到 70000 尼特：打中 0 号的 0');
});
