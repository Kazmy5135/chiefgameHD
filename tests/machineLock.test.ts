import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MachineLock } from '../tools/lib/machineLock.ts';

const id = `machine-lock-test-${process.pid}`;
const directory = path.join(tmpdir(), `${id}.lock`);
const lock = new MachineLock({ id, label: '测试', stuckAfterMs: 60_000 });

/** 别的进程报的，按听到的先后。 */
const order: string[] = [];

beforeEach(() => {
  order.length = 0;
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => {
  for (const name of [`${id}.lock`, `${id}-2.lock`, `${id}.queue`])
    rmSync(path.join(tmpdir(), name), { recursive: true, force: true });
});

/** 另起一个进程去排，进去、出来时各报一声。 */
function useElsewhere(name: string, rank: number, slots = 1): Promise<void> {
  const module = new URL('../tools/lib/machineLock.ts', import.meta.url).href;
  const code = `
    import { MachineLock } from ${JSON.stringify(module)};
    const say = console.log;
    console.log = () => undefined;
    const lock = new MachineLock({ id: ${JSON.stringify(id)}, label: '', stuckAfterMs: 60000, slots: ${slots} });
    await lock.use(${rank}, async () => {
      say('进');
      await new Promise((resolve) => setTimeout(resolve, 300));
      say('出');
    });`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code, name]);
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    for (const word of text.trim().split('\n')) order.push(`${name}${word.trim()}`);
  });
  return new Promise((resolve) => child.once('exit', () => resolve()));
}
it('一次只有一个在用，按排位轮；占着时出错也会放开', async () => {
  const waiting: Promise<void>[] = [];
  const failed = lock.use(1000, async () => {
    waiting.push(useElsewhere('丙', 3000), useElsewhere('乙', 2000));
    await vi.waitFor(() => expect(lock.line.tickets()).toHaveLength(2), 10_000);
    throw new Error('甲');
  });
  await expect(failed).rejects.toThrow('甲');
  await Promise.all(waiting);
  expect(order).toEqual(['乙进', '乙出', '丙进', '丙出']);
});

it('有几个位子就能几个一起用，再多的等着', async () => {
  await Promise.all(['甲', '乙', '丙'].map((name, i) => useElsewhere(name, 1000 + i, 2)));
  const using = order.map((_, i) =>
    order.slice(0, i + 1).reduce((n, said) => n + (said.endsWith('进') ? 1 : -1), 0),
  );
  expect(Math.max(...using)).toBe(2);
  expect(order).toHaveLength(6);
});

it('票被撤下就报错，不再等', async () => {
  mkdirSync(directory);
  writeFileSync(path.join(directory, 'pid'), String(process.pid));
  const waiting = lock.use(1000, () => Promise.resolve());
  await vi.waitFor(() => expect(lock.line.tickets()).toHaveLength(1));
  lock.line.remove(lock.line.tickets()[0]);
  await expect(waiting).rejects.toThrow('票被撤下');
});

it('占着的进程已经没了，就接过来', async () => {
  mkdirSync(directory);
  writeFileSync(path.join(directory, 'pid'), '999999999');
  const { result } = await lock.use(1000, () => Promise.resolve('好'));
  expect(result).toBe('好');
});
