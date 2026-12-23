// check: SCREEN_STEPS=64
// 沿深度金字塔追踪屏幕空间光线。空的地方一次跨过一大格，碰到东西再逐级细看。
// 占用组 1 的 60 号绑定。需要 define SCREEN_STEPS。
#include "engine/shaders/gbuffer.wgsl"

// 每级取最近的深度（反向深度的最大值）
@group(1) @binding(60) var hzb: texture_2d<f32>;

struct ScreenHit {
  uv: vec2f,
  isHit: bool,
}

const NO_SCREEN_HIT = ScreenHit(vec2f(0.0), false);

fn traceScreen(origin: vec3f, direction: vec3f, startPixel: vec2f) -> ScreenHit {
  let start = projectPoint(origin);
  let along = screenDirection(origin, direction, start);
  let inverse = 1.0 / select(along, vec3f(1e-9), abs(along) < vec3f(1e-9));
  let stepSide = select(vec2f(0.0), vec2f(1.0), along.xy >= vec2f(0.0));
  let nudge = select(vec2f(-1.0), vec2f(1.0), along.xy >= vec2f(0.0)) * 0.005 * frame.inverseResolution;
  let coarsest = i32(textureNumLevels(hzb)) - 1;

  // 先走出自己所在的像素
  var t = cellExit(start.xy, along, inverse, stepSide, nudge, start, frame.resolution);
  var position = start + along * t;
  var mip = 0;
  for (var i = 0; i < SCREEN_STEPS && mip >= 0; i++) {
    if (any(position.xy < vec2f(0.0)) || any(position.xy >= vec2f(1.0)) || position.z <= 0.0) {
      return NO_SCREEN_HIT;
    }
    let size = vec2f(textureDimensions(hzb, mip));
    let surface = textureLoad(hzb, vec2u(position.xy * size), mip).r;
    let isInFront = position.z > surface;
    if (isInFront) {
      let exit = cellExit(position.xy, along, inverse, stepSide, nudge, start, size);
      // 朝远处走时才可能穿到这一格的表面后面
      let reach = select(1e9, (surface - start.z) * inverse.z, along.z < 0.0);
      t = min(exit, reach);
      position = start + along * t;
      mip = select(mip - 1, min(mip + 1, coarsest), exit < reach);
    } else {
      mip--;
    }
  }
  if (mip >= 0) {
    return NO_SCREEN_HIT;
  }
  return validate(position, direction, startPixel);
}

// 屏幕上走到这一格边界时的参数
fn cellExit(uv: vec2f, along: vec3f, inverse: vec3f, stepSide: vec2f, nudge: vec2f, start: vec3f, size: vec2f) -> f32 {
  let boundary = (floor(uv * size) + stepSide) / size + nudge;
  let t = (boundary - start.xy) * inverse.xy;
  return min(t.x, t.y);
}

// 深度缓冲只有薄薄一层，要确认光线是打在表面上，而不是从它背后穿过
fn validate(position: vec3f, direction: vec3f, startPixel: vec2f) -> ScreenHit {
  let hitPixel = position.xy * frame.resolution;
  if (any(position.xy < vec2f(0.0)) || any(position.xy >= vec2f(1.0)) || distance(hitPixel, startPixel) < 1.5) {
    return NO_SCREEN_HIT;
  }
  let pixel = vec2u(hitPixel);
  let surface = textureLoad(gDepth, pixel, 0);
  if (surface <= 0.0) {
    return NO_SCREEN_HIT;
  }
  let normal = octahedralDecode(textureLoad(gNormal, pixel, 0).xy);
  let surfaceDepth = viewDepthFromDepth(surface);
  let thickness = 0.03 + 0.01 * surfaceDepth;
  let isOnSurface = abs(viewDepthFromDepth(position.z) - surfaceDepth) < thickness;
  return ScreenHit(position.xy, isOnSurface && dot(normal, direction) < 0.0);
}

fn projectPoint(position: vec3f) -> vec3f {
  let clip = frame.viewProjection * vec4f(position, 1.0);
  return vec3f(uvFromClip(clip.xy / clip.w), clip.z / clip.w);
}

// 屏幕空间里的走向。朝相机射的光线只往前探一小段，免得投影点跑到相机背后
fn screenDirection(origin: vec3f, direction: vec3f, start: vec3f) -> vec3f {
  let clip = frame.viewProjection * vec4f(origin, 1.0);
  let approach = -(frame.viewProjection * vec4f(direction, 0.0)).w;
  let distance = select(1.0, min(1.0, 0.5 * clip.w / max(approach, 1e-5)), approach > 0.0);
  let delta = projectPoint(origin + direction * distance) - start;
  return delta / max(max(abs(delta.x), abs(delta.y)), 1e-9);
}
