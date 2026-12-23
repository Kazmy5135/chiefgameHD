// 铺满画面的大三角形。片元着色器从 uv 取屏幕坐标，原点左上。
struct FullscreenVertex {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn fullscreenVertex(@builtin(vertex_index) index: u32) -> FullscreenVertex {
  let uv = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  return FullscreenVertex(vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.0, 1.0), uv);
}
