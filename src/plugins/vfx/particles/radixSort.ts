import type { GraphBuffer, RenderGraph } from '#engine';

const SHADERS = 'plugins/vfx/shaders/sort';
/** 与 shaders/sort/layout.wgsl 一致。 */
const TILE = 256;
const RADIX = 16;
export const MAX_SORT_COUNT = TILE * 256;

/** 按高 16 位从小到大原地排好 entries 的前 count 个，低 16 位跟着走。 */
export function addSortPasses(graph: RenderGraph, entries: GraphBuffer, count: number): void {
  if (count > MAX_SORT_COUNT) throw new Error(`一次最多排 ${MAX_SORT_COUNT} 个，给了 ${count} 个`);
  const tileCount = Math.ceil(count / TILE);
  const swap = graph.buffer('vfx.orderSwap', entries.size);
  const counters = graph.buffer('vfx.sortCounters', tileCount * RADIX * 4);
  const groups = [tileCount, 1, 1] as const;

  // 四趟是偶数，结果正好回到 entries
  let [source, destination] = [entries, swap];
  for (const shift of [16, 20, 24, 28]) {
    const params = { count, tileCount, shift };
    graph.compute({
      name: 'vfx.sort',
      shader: { path: `${SHADERS}/count.wgsl` },
      bindings: { params, source, counters },
      dispatch: { groups },
    });
    graph.compute({
      name: 'vfx.sort',
      shader: { path: `${SHADERS}/scan.wgsl` },
      bindings: { params, counters },
      dispatch: { groups: [1, 1, 1] },
    });
    graph.compute({
      name: 'vfx.sort',
      shader: { path: `${SHADERS}/scatter.wgsl` },
      bindings: { params, source, counters, destination },
      dispatch: { groups },
    });
    [source, destination] = [destination, source];
  }
}
