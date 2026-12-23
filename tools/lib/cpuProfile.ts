import type { CDPSession } from 'playwright-core';

/** Chrome 给的采样结果里用得到的部分。 */
export interface CpuProfile {
  readonly nodes: readonly {
    readonly id: number;
    readonly children?: readonly number[];
    readonly callFrame: CallFrame;
  }[];
  readonly samples?: readonly number[];
  readonly timeDeltas?: readonly number[];
}

/** 采样间隔，微秒。再密会拖慢被量的页面。 */
const INTERVAL_US = 500;

export async function startProfile(session: CDPSession): Promise<void> {
  await session.send('Profiler.enable');
  await session.send('Profiler.setSamplingInterval', { interval: INTERVAL_US });
  await session.send('Profiler.start');
}

export async function stopProfile(session: CDPSession): Promise<CpuProfile> {
  return (await session.send('Profiler.stop')).profile;
}

export interface CallFrame {
  readonly functionName: string;
  readonly url: string;
}

/** 主线程的一段时间：花了多少毫秒，当时的调用链，从里到外。 */
export interface Slice {
  readonly ms: number;
  readonly stack: readonly CallFrame[];
}

export function slicesOf({ nodes, samples = [], timeDeltas = [] }: CpuProfile): Slice[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const parents = new Map(nodes.flatMap(({ id, children = [] }) => children.map((child) => [child, id])));
  const stacks = new Map<number, CallFrame[]>();
  const stackOf = (id: number): CallFrame[] => {
    const known = stacks.get(id);
    if (known) return known;
    const parent = parents.get(id);
    const stack = [byId.get(id)!.callFrame, ...(parent === undefined ? [] : stackOf(parent))];
    stacks.set(id, stack);
    return stack;
  };
  // timeDeltas[i] 是第 i 次采样离上一次多久，所以一次采样管到下一次为止
  return samples.map((id, i) => ({ ms: (timeDeltas[i + 1] ?? 0) / 1000, stack: stackOf(id) }));
}

/**
 * 这段时间算谁的：调用链上最近的插件，没有插件就是引擎。
 * 给水面画倒影时引擎花的时间算水面的，因为只有水面能决定画不画。
 */
export function ownerOf({ stack }: Slice): string {
  for (const { url } of stack) {
    const plugin = /\/src\/plugins\/([\w-]+)\//.exec(url);
    if (plugin) return plugin[1];
  }
  return '引擎';
}

/** 在做什么：归谁，加上最里层自己代码所在的目录。回收内存单列，说不清是谁的。 */
export function workOf(slice: Slice): string {
  if (slice.stack[0].functionName === '(garbage collector)') return '回收内存';
  const own = slice.stack.find(({ url }) => url.includes('/src/'));
  if (!own) return '浏览器';
  const folder = /\/src\/(?:plugins\/)?(.+)\/[^/]+$/.exec(own.url)?.[1] ?? '';
  const owner = ownerOf(slice);
  return folder.startsWith(owner) || owner === '引擎' ? folder : `${owner} 用 ${folder}`;
}

export function functionOf({ stack: [{ functionName, url }] }: Slice): string {
  const file = url.split('?')[0].split('/').slice(-2).join('/');
  return `${functionName || '匿名'} ${file}`.trim();
}

/** 不在忙，等着下一帧。 */
export function isIdle({ stack }: Slice): boolean {
  return stack[0].functionName === '(idle)';
}

/** 按 key 归类加总，从大到小。 */
export function totalBy(slices: readonly Slice[], key: (slice: Slice) => string): [string, number][] {
  const totals = new Map<string, number>();
  for (const slice of slices) totals.set(key(slice), (totals.get(key(slice)) ?? 0) + slice.ms);
  return [...totals].toSorted(([, a], [, b]) => b - a);
}
