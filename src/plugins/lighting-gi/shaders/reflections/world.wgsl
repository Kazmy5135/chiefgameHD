// check: DIVISOR=2 BOUNCES=1 USE_PREVIOUS_FRAME=true
// check: DIVISOR=1 BOUNCES=2 USE_PREVIOUS_FRAME=false
// 反射第二步：屏幕里追不到的光线改追 BVH，画面外的东西也能反射到。
// 需要 define DIVISOR、BOUNCES、USE_PREVIOUS_FRAME。
#include "engine/shaders/gbuffer.wgsl"
#include "plugins/lighting-gi/shaders/common/tile.wgsl"
#include "plugins/lighting-gi/shaders/reflections/previous_frame.wgsl"
#include "plugins/lighting-gi/shaders/trace/path.wgsl"

// 粗糙度在这两者之间，天空从清楚过渡到只剩大势：水面的倒影和背景对得上，铜皮、木板拿到照亮场景的天光
const SHARP_SKY_ROUGHNESS = 0.1;
const BLURRED_SKY_ROUGHNESS = 0.25;

struct FilledQueue {
  dispatch: vec3u,
  count: u32,
  tiles: array<u32>,
}

@group(1) @binding(0) var<storage, read> queue: FilledQueue;
@group(1) @binding(1) var rayDirection: texture_2d<f32>;
@group(1) @binding(2) var rayColor: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= queue.count) {
    return;
  }
  let packed = queue.tiles[id.x];
  let tile = vec2u(packed & 0xffffu, packed >> 16u);
  let pixel = tileSample(tile);
  let point = loadShadingPoint(pixel);
  let direction = textureLoad(rayDirection, tile, 0).xyz;
  let ray = TraceRay(leavePixel(point.position, point.normal), normalize(direction), 0.0, PATH_DISTANCE);
  let hit = traceClosest(ray);
#if USE_PREVIOUS_FRAME
  // 落点恰好在画面里看得见，就用真正的画面颜色：和屏幕空间那部分接得上，还省了上光
  if (hit.triangle != TRACE_MISS) {
    let seen = seenOnScreen(ray.origin + ray.direction * hit.distance);
    if (seen.a > 0.0) {
      textureStore(rayColor, tile, vec4f(seen.rgb, hit.distance));
      return;
    }
  }
#endif
  let skyBlur = smoothstep(SHARP_SKY_ROUGHNESS, BLURRED_SKY_ROUGHNESS, reflectionRoughness(point));
  let path = shadePath(ray, hit, PathViewer(true, skyBlur), u32(BOUNCES), vec3u(pixel, frame.frameIndex));
  textureStore(rayColor, tile, vec4f(path.radiance * frame.exposure, path.distance));
}

fn seenOnScreen(position: vec3f) -> vec4f {
  let clip = frame.viewProjection * vec4f(position, 1.0);
  let uv = uvFromClip(clip.xy / max(clip.w, 1e-5));
  if (clip.w <= frame.near || any(uv < vec2f(0.0)) || any(uv >= vec2f(1.0))) {
    return vec4f(0.0);
  }
  let depth = textureLoad(gDepth, vec2u(uv * frame.resolution), 0);
  if (depth <= 0.0 || abs(viewDepthFromDepth(depth) - clip.w) > 0.01 * clip.w + 0.01) {
    return vec4f(0.0);
  }
  return previousColor(uv);
}
