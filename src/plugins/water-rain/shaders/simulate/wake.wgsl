// 推水模拟的窗口：格子按世界坐标编号，纹理循环使用。
struct Wake {
  /** 窗口最小角的格子编号，这一步的和上一步的。 */
  origin: vec2i,
  previousOrigin: vec2i,
  cell: f32,
  dt: f32,
  speed: f32,
  damping: f32,
  /** 这一步要不要加上受力图里的冲量，1 或 0。 */
  impulse: f32,
}
@group(1) @binding(0) var<uniform> wake: Wake;
