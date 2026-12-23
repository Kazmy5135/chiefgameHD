#include "plugins/lighting-gi/shaders/common/ray_queue.wgsl"

// 开头三个字就是间接派发的参数，每帧从 0 组加起
struct RayQueue {
  groupsX: atomic<u32>,
  groupsY: u32,
  groupsZ: u32,
  count: atomic<u32>,
  // 低分辨率的格子坐标，x 在低 16 位
  tiles: array<u32>,
}

@group(1) @binding(63) var<storage, read_write> queue: RayQueue;

fn enqueue(tile: vec2u) {
  let index = atomicAdd(&queue.count, 1u);
  queue.tiles[index] = packTile(tile);
  if (index % u32(QUEUE_GROUP_SIZE) == 0u) {
    atomicAdd(&queue.groupsX, 1u);
  }
}
