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

it('先到的排在前面，走了就轮到下一个', () => {
  const [first, second] = [new WaitingLine(directory, () => true), new WaitingLine(directory, () => true)];
  const leaveSecond = second.join(2, 2000);
  const leaveFirst = first.join(1, 1000);
  expect([first.countAhead(), second.countAhead()]).toEqual([0, 1]);
  leaveFirst();
  expect(second.countAhead()).toBe(0);
  leaveSecond();
});

it('排队时被杀掉的不占位置', () => {
  new WaitingLine(directory, () => true).join(1, 1000);
  const line = new WaitingLine(directory, (pid) => pid !== 1);
  line.join(2, 2000);
  expect(line.countAhead()).toBe(0);
  expect(readdirSync(directory)).toEqual(['2000-2']);
});
