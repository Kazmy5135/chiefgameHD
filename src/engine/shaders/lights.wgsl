// 局部灯和分簇。占用组 1 的 110、111 号绑定。
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/light_types.wgsl"

@group(1) @binding(110) var<storage, read> lights: array<Light>;
@group(1) @binding(111) var<storage, read> clusters: array<vec4u>;

fn clusterSlice(viewDepth: f32) -> u32 {
  let t = log2(viewDepth / CLUSTER_NEAR) / log2(CLUSTER_FAR / CLUSTER_NEAR);
  return u32(clamp(t * f32(CLUSTER_COUNT_Z), 0.0, f32(CLUSTER_COUNT_Z - 1)));
}

// 当前视角画面上某点所在的簇；每簇占 clusters 里连续两个元素
fn clusterIndex(uv: vec2f, viewDepth: f32) -> u32 {
  let grid = vec2f(f32(CLUSTER_COUNT_X), f32(CLUSTER_COUNT_Y));
  let cell = vec2u(clamp(uv * grid, vec2f(0.0), grid - 1.0));
  let x = u32(CLUSTER_COUNT_X);
  let y = u32(CLUSTER_COUNT_Y);
  return cell.x + x * (cell.y + y * clusterSlice(viewDepth));
}

// 世界里任意一点所在的簇。画面外的点取最靠边的那个，可能漏掉只照到画面外的灯
fn clusterAt(position: vec3f) -> u32 {
  let clip = frame.stableViewProjection * vec4f(position, 1.0);
  let depth = max(clip.w, CLUSTER_NEAR);
  return clusterIndex(uvFromClip(clip.xy / depth), depth);
}

// 依次取出一个簇里的灯：
//   var cursor = beginLights(clusterAt(position));
//   while (nextLight(&cursor)) { let light = lights[cursor.light]; ... }
struct LightCursor {
  light: u32,
  cluster: u32,
  word: u32,
  mask: u32,
}

fn beginLights(cluster: u32) -> LightCursor {
  return LightCursor(0u, cluster * 2u, 0u, clusters[cluster * 2u].x);
}

fn nextLight(cursor: ptr<function, LightCursor>) -> bool {
  while ((*cursor).mask == 0u) {
    (*cursor).word++;
    if ((*cursor).word >= 8u) {
      return false;
    }
    (*cursor).mask = clusters[(*cursor).cluster + (*cursor).word / 4u][(*cursor).word % 4u];
  }
  (*cursor).light = (*cursor).word * 32u + firstTrailingBit((*cursor).mask);
  (*cursor).mask &= (*cursor).mask - 1u;
  return true;
}
