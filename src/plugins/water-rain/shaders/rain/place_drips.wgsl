// 收集滴水点第二步：把个数累加成每组的起始位置，一行一个线程，全在一个工作组里。顺手写好间接绘制的参数。
#include "plugins/water-rain/shaders/rain/find_eaves.wgsl"

@group(1) @binding(1) var<storage, read> counts: array<u32>;
@group(1) @binding(2) var<storage, read_write> starts: array<u32>;
/** 两份 drawIndirect 参数：每滴水一个方片，每处水帘一个方片。 */
@group(1) @binding(3) var<storage, read_write> drawArguments: array<u32, 8>;

/** 挡雨深度图最多 4096，一组管 16 个纹素，所以最多这么多行。 */
const MAX_ROWS = 256;
var<workgroup> rowTotals: array<u32, MAX_ROWS>;

@compute @workgroup_size(MAX_ROWS)
fn main(@builtin(local_invocation_index) row: u32) {
  if (row < collect.groups) {
    var total = 0u;
    for (var column = 0u; column < collect.groups; column++) {
      total += counts[row * collect.groups + column];
    }
    rowTotals[row] = total;
  }
  workgroupBarrier();
  if (row >= collect.groups) {
    return;
  }
  var start = 0u;
  for (var above = 0u; above < row; above++) {
    start += rowTotals[above];
  }
  for (var column = 0u; column < collect.groups; column++) {
    let cell = row * collect.groups + column;
    starts[cell] = start;
    start += counts[cell];
  }
  if (row == collect.groups - 1u) {
    let sites = min(start, collect.capacity);
    drawArguments = array(4u, sites * collect.dropsPerSite, 0u, 0u, 4u, sites, 0u, 0u);
  }
}
