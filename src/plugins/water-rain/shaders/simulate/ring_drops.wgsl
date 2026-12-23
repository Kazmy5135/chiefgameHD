// 先算好每一格此刻的雨滴。落点由哈希决定，是时间的纯函数，跳到任意时刻都对。
#include "plugins/water-rain/shaders/simulate/rings.wgsl"
#include "plugins/water-rain/shaders/lib/random.wgsl"

@group(1) @binding(2) var<storage, read_write> drops: array<RingDrop>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let perLayer = u32(rings.cells * rings.cells);
  if (id.x >= perLayer * rings.layers) {
    return;
  }
  let layer = id.x / perLayer;
  let index = id.x % perLayer;
  let timing = random2(index, layer * 7u + 1u).x;
  let clock = rings.time / rings.lifetime + timing;
  let chance = random4(index, hash2u(vec2u(u32(floor(clock)), layer)).x);
  let size = select(0.0, 0.5 + chance.w, chance.z < rings.rain);
  drops[id.x] = RingDrop(chance.xy, fract(clock) * rings.lifetime, size);
}
