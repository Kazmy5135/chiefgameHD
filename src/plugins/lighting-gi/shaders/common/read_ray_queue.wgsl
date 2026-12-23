#include "plugins/lighting-gi/shaders/common/ray_queue.wgsl"

struct FilledQueue {
  dispatch: vec3u,
  count: u32,
  tiles: array<u32>,
}

@group(1) @binding(63) var<storage, read> queue: FilledQueue;
