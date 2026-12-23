// 汽浓度网格的位置和格子编号。
struct SteamGrid {
  origin: vec3f,
  // 米
  cellSize: f32,
  // 三个方向各有几格
  size: vec3f,
}

// 累加时用的定点倍数
const FIXED_POINT = 4096.0;

@group(1) @binding(63) var<uniform> steamGrid: SteamGrid;

// 每格连着存两个数：消光、散射。白汽两者相等，墨雾只挡光、几乎不散射
fn cellAddress(cell: vec3u) -> u32 {
  let size = vec3u(steamGrid.size);
  return 2u * (cell.x + size.x * (cell.y + size.y * cell.z));
}
