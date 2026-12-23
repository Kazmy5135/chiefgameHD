#include "plugins/vfx/shaders/sort/layout.wgsl"

@group(1) @binding(1) var<storage, read> source: array<u32>;
@group(1) @binding(2) var<storage, read> counters: array<u32>;
@group(1) @binding(3) var<storage, read_write> destination: array<u32>;

// 每一类一张 256 位的位图，记着组里哪些元素属于它；数前面有几个 1 就是组内名次
var<workgroup> members: array<atomic<u32>, 128>;

@compute @workgroup_size(256)
fn scatterEntries(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) index: u32) {
  let position = group.x * TILE + index;
  let isPresent = position < params.count;
  let entry = source[min(position, params.count - 1u)];
  let bitmap = digitOf(entry) * 8u;
  let word = index / 32u;
  let bit = 1u << (index % 32u);
  if (isPresent) {
    atomicOr(&members[bitmap + word], bit);
  }
  workgroupBarrier();
  if (!isPresent) {
    return;
  }
  var rank = countOneBits(atomicLoad(&members[bitmap + word]) & (bit - 1u));
  for (var i = 0u; i < word; i++) {
    rank += countOneBits(atomicLoad(&members[bitmap + i]));
  }
  destination[counters[counterIndex(digitOf(entry), group.x)] + rank] = entry;
}
