// 要追的光线排成一队，占用组 1 的 63 号绑定。空着的不占显卡的位置，比在原地跳过省得多。
// 往里加用 fill_ray_queue.wgsl，取出来用 read_ray_queue.wgsl。
const QUEUE_GROUP_SIZE = 64;

fn packTile(tile: vec2u) -> u32 {
  return tile.x | (tile.y << 16u);
}

fn unpackTile(packed: u32) -> vec2u {
  return vec2u(packed & 0xffffu, packed >> 16u);
}
