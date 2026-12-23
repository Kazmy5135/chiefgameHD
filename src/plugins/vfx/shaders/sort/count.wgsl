#include "plugins/vfx/shaders/sort/layout.wgsl"

@group(1) @binding(1) var<storage, read> source: array<u32>;
@group(1) @binding(2) var<storage, read_write> counters: array<u32>;

var<workgroup> histogram: array<atomic<u32>, 16>;

@compute @workgroup_size(256)
fn countDigits(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) index: u32) {
  let position = group.x * TILE + index;
  if (position < params.count) {
    atomicAdd(&histogram[digitOf(source[position])], 1u);
  }
  workgroupBarrier();
  if (index < RADIX) {
    counters[counterIndex(index, group.x)] = atomicLoad(&histogram[index]);
  }
}
