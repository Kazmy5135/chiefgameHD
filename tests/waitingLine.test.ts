import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { WaitingLine, type TicketNote } from '../tools/lib/waitingLine.ts';

let directory: string;
let line: WaitingLine;
const dead = new Set<number>();
beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'waiting-line-'));
  dead.clear();
  line = new WaitingLine(directory, (pid) => !dead.has(pid));
});
afterEach(() => rmSync(directory, { recursive: true }));

const doing = (command: string, where = 'D:/a'): TicketNote => ({ directory: where, command, since: 0 });

it('排位早的在前面，走了就轮到下一个', () => {
  line.join(2000, doing('乙'), 2);
  line.join(1000, doing('甲'), 1);
  expect([line.countAhead(1), line.countAhead(2)]).toEqual([0, 1]);
  line.leave(1);
  expect(line.countAhead(2)).toBe(0);
});

it('排队时被杀掉的不占位置', () => {
  line.join(1000, doing('甲'), 1);
  line.join(2000, doing('乙'), 2);
  dead.add(1);
  expect(line.countAhead(2)).toBe(0);
  expect(readdirSync(directory)).toEqual(['2000-2']);
});

it('同一个目录里又排了一次同样的命令，只留新的；别处的、别的命令不受影响', () => {
  line.join(1000, doing('review'), 1);
  line.join(1100, doing('review', 'D:/b'), 2);
  line.join(1200, doing('shot'), 3);
  line.join(3000, doing('review'), 4);
  expect(line.countAhead(1)).toBeUndefined();
  expect(line.tickets().map(({ pid }) => pid)).toEqual([2, 3, 4]);
});

it('改票就能调位置', () => {
  line.join(1000, doing('甲'), 1);
  line.join(2000, doing('乙'), 2);
  line.move(line.tickets()[1], 999);
  expect([line.countAhead(1), line.countAhead(2)]).toEqual([1, 0]);
});
