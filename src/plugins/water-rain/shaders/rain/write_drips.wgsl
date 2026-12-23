// 收集滴水点第三步：各组从自己的起始位置写起，组内按编号排。
#include "plugins/water-rain/shaders/rain/find_eaves.wgsl"

@group(1) @binding(1) var<storage, read> starts: array<u32>;
@group(1) @binding(2) var<storage, read_write> sites: array<DripSite>;

var<workgroup> isEave: array<u32, 64>;

@compute @workgroup_size(8, 8)
fn main(
  @builtin(global_invocation_id) id: vec3u,
  @builtin(workgroup_id) group: vec3u,
  @builtin(local_invocation_index) index: u32,
) {
  let site = findEave(id.xy);
  isEave[index] = select(0u, 1u, site.supply > 0.0);
  workgroupBarrier();
  if (site.supply <= 0.0) {
    return;
  }
  var slot = starts[group.y * collect.groups + group.x];
  for (var i = 0u; i < index; i++) {
    slot += isEave[i];
  }
  if (slot < collect.capacity) {
    sites[slot] = site;
  }
}
