// 基数排序：每趟按 4 位分 16 类，四趟排完键的高 16 位。稳定，所以同样的输入总得到同样的次序。
// 一组 256 个元素；最多 65536 个元素、256 组。计数表按「类 × 组」排，前缀和之后就是每组每类的起点。
const RADIX = 16u;
const TILE = 256u;

struct SortParams {
  count: u32,
  tileCount: u32,
  // 这一趟看哪 4 位
  shift: u32,
}

@group(1) @binding(0) var<uniform> params: SortParams;

fn digitOf(entry: u32) -> u32 {
  return (entry >> params.shift) & (RADIX - 1u);
}

fn counterIndex(digit: u32, tile: u32) -> u32 {
  return digit * params.tileCount + tile;
}
