import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { WaitingLine } from '../tools/lib/waitingLine.ts';

let directory: string;
beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'waiting-line-'));
});
afterEach(() => rmSync(directory, { recursive: true }));

it('排位早的在前面，走了就轮到下一个', () => {
  const first = new WaitingLine(directory, () => true, 1000, 1);
  const second = new WaitingLine(directory, () => true, 2000, 2);
  second.join();
  const leaveFirst = first.join();
  expect([first.countAhead(), second.countAhead()]).toEqual([0, 1]);
  leaveFirst();
  expect(second.countAhead()).toBe(0);
});

it('离队再站，排位还是原来的', () => {
  const long = new WaitingLine(directory, () => true, 2000, 1);
  long.join()();
  new WaitingLine(directory, () => true, 1500, 2).join();
  new WaitingLine(directory, () => true, 2500, 3).join();
  expect(long.countAhead()).toBe(1);
});

it('排队时被杀掉的不占位置', () => {
  new WaitingLine(directory, () => true, 1000, 1).join();
  const line = new WaitingLine(directory, (pid) => pid !== 1, 2000, 2);
  line.join();
  expect(line.countAhead()).toBe(0);
  expect(readdirSync(directory)).toEqual(['2000-2']);
});
