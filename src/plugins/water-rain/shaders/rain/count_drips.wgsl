// 收集滴水点第一步：数一数每组有几个檐口。
// 分三步而不是抢着往里追加，因为抢到的先后每次不同，画出来的叠放次序就不同，截图没法重现。
#include "plugins/water-rain/shaders/rain/find_eaves.wgsl"

@group(1) @binding(1) var<storage, read_write> counts: array<u32>;

var<workgroup> found: atomic<u32>;

@compute @workgroup_size(8, 8)
fn main(
  @builtin(global_invocation_id) id: vec3u,
  @builtin(workgroup_id) group: vec3u,
  @builtin(local_invocation_index) index: u32,
) {
  if (findEave(id.xy).supply > 0.0) {
    atomicAdd(&found, 1u);
  }
  workgroupBarrier();
  if (index == 0u) {
    counts[group.y * collect.groups + group.x] = atomicLoad(&found);
  }
}
