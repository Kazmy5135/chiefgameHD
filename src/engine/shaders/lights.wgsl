// 局部灯和分簇。占用组 1 的 110、111 号绑定。
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/light_types.wgsl"

@group(1) @binding(110) var<storage, read> lights: array<Light>;
@group(1) @binding(111) var<storage, read> clusters: array<vec4u>;

fn clusterSlice(viewDepth: f32) -> u32 {
  let t = log2(viewDepth / CLUSTER_NEAR) / log2(CLUSTER_FAR / CLUSTER_NEAR);
  return u32(clamp(t * f32(CLUSTER_COUNT_Z), 0.0, f32(CLUSTER_COUNT_Z - 1)));
}

// 主相机画面上某点所在的簇；每簇占 clusters 里连续两个元素
fn clusterIndex(uv: vec2f, viewDepth: f32) -> u32 {
  let grid = vec2f(f32(CLUSTER_COUNT_X), f32(CLUSTER_COUNT_Y));
  let cell = vec2u(clamp(uv * grid, vec2f(0.0), grid - 1.0));
  let x = u32(CLUSTER_COUNT_X);
  let y = u32(CLUSTER_COUNT_Y);
  return cell.x + x * (cell.y + y * clusterSlice(viewDepth));
}
