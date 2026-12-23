// 一个工作组做完整张计数表的前缀和：每个线程管连续 16 个，再在组内合并。
#include "plugins/vfx/shaders/sort/layout.wgsl"

const SPAN = 16u;

@group(1) @binding(1) var<storage, read_write> counters: array<u32>;

var<workgroup> partial: array<u32, 256>;

@compute @workgroup_size(256)
fn scanCounters(@builtin(local_invocation_index) index: u32) {
  let total = RADIX * params.tileCount;
  let start = index * SPAN;
  let end = min(start + SPAN, total);
  var sum = 0u;
  for (var i = start; i < end; i++) {
    sum += counters[i];
  }
  partial[index] = sum;
  workgroupBarrier();

  // Sklansky：每一轮把左半段的末尾加到右半段
  for (var half = 1u; half < 256u; half *= 2u) {
    if ((index & half) != 0u) {
      partial[index] += partial[(index & ~(half * 2u - 1u)) + half - 1u];
    }
    workgroupBarrier();
  }

  var running = partial[index] - sum;
  for (var i = start; i < end; i++) {
    let count = counters[i];
    counters[i] = running;
    running += count;
  }
}
