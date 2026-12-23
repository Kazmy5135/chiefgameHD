import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MachineLock } from '../tools/lib/machineLock.ts';

const id = `machine-lock-test-${process.pid}`;
const directory = path.join(tmpdir(), `${id}.lock`);
const lock = new MachineLock({ id, label: '测试', stuckAfterMs: 60_000 });

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => {
  for (const suffix of ['lock', 'queue'])
    rmSync(path.join(tmpdir(), `${id}.${suffix}`), { recursive: true, force: true });
});

it('一次只有一个在用，按排位轮，前一个出错也会放开', async () => {
  const order: string[] = [];
  const use = (rank: number, name: string, fails = false): Promise<unknown> =>
    lock.use(rank, async () => {
      order.push(`${name} 进`);
      await Promise.resolve();
      order.push(`${name} 出`);
      if (fails) throw new Error(name);
    });
  const first = use(1000, '甲', true);
  const late = use(3000, '丙');
  const early = use(2000, '乙');
  await expect(first).rejects.toThrow('甲');
  await Promise.all([late, early]);
  expect(order).toEqual(['甲 进', '甲 出', '乙 进', '乙 出', '丙 进', '丙 出']);
});

it('占着的进程已经没了，就接过来', async () => {
  mkdirSync(directory);
  writeFileSync(path.join(directory, 'pid'), '999999999');
  const { result } = await lock.use(1000, () => Promise.resolve('好'));
  expect(result).toBe('好');
});
