// 平面反射：镜像相机画了一张倒影，按每个像素自己的水面朝向去查。
// 直接拿法线去偏移贴图会糊成一片；这里真的算反射光线打到多远，倒影才会被波纹断开、竖着拉长。
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/indirect.wgsl"
#include "plugins/water-rain/shaders/lib/water_level.wgsl"
#include "plugins/water-rain/shaders/water/water_look.wgsl"

@group(1) @binding(5) var mirrorColor: texture_2d<f32>;
@group(1) @binding(6) var mirrorDepth: texture_depth_2d;

const SKY_DISTANCE = 2000.0;

fn mirrorUv(position: vec3f) -> vec2f {
  let clip = look.mirrorViewProjection * vec4f(position, 1.0);
  return uvFromClip(clip.xy / max(clip.w, 1e-4));
}

/** 从镜像相机沿 direction 看，深度值对应走多远。近平面是斜的，不能用平常的换算。 */
fn mirrorDistance(eye: vec3f, direction: vec3f, depth: f32) -> f32 {
  if (depth <= 0.0) {
    return SKY_DISTANCE;
  }
  let start = look.mirrorViewProjection * vec4f(eye, 1.0);
  let step = look.mirrorViewProjection * vec4f(direction, 0.0);
  // depth = (start.z + t·step.z) / (start.w + t·step.w)
  return min((start.z - depth * start.w) / (depth * step.w - step.z), SKY_DISTANCE);
}

/** 点 position 朝 aim 看出去，倒影图里实际碰到的东西离 position 多远。 */
fn mirrorHitDistance(position: vec3f, aim: vec3f) -> f32 {
  let eye = mirroredPoint(frame.cameraPosition);
  let direction = normalize(aim - eye);
  let size = vec2f(textureDimensions(mirrorDepth));
  let pixel = clamp(vec2i(mirrorUv(aim) * size), vec2i(0), vec2i(size) - 1);
  let depth = textureLoad(mirrorDepth, pixel, 0);
  return distance(eye + direction * mirrorDistance(eye, direction, depth), position);
}

struct Reflection {
  /** 已乘上查到的比例；没查到的那部分由调用方拿 unseenReflection 统一补一次。 */
  color: vec3f,
  missing: f32,
  /** 倒影里的东西离水面多远。 */
  distance: f32,
}

fn traceReflection(position: vec3f, direction: vec3f, level: f32) -> Reflection {
  // 先按平水面猜距离，再用猜到的点修正两次。
  let eye = mirroredPoint(frame.cameraPosition);
  var travel = mirrorHitDistance(position, position + normalize(position - eye) * 0.01);
  for (var i = 0; i < 2; i++) {
    travel = mirrorHitDistance(position, position + direction * travel);
  }
  let uv = mirrorUv(position + direction * travel);
  let edge = smoothstep(vec2f(-0.02), vec2f(0.02), uv) * smoothstep(vec2f(1.02), vec2f(0.98), uv);
  // 倒影图里已经铺好天空，只有查到图外才算没查到。
  let seen = textureSampleLevel(mirrorColor, linearClamp, uv, level).rgb;
  let inside = edge.x * edge.y;
  return Reflection(seen * inside, 1.0 - inside, travel);
}

/** 倒影图外面是什么：查那个方向的平均亮度。封闭的筒里是铜壁，露天是天，不能一律补天空。 */
fn unseenReflection(position: vec3f, direction: vec3f) -> vec3f {
  // 辐照度体一格一米多，贴着墙取会混进墙外的天光；往镜头这边和往上挪半格，那里一定是空的。
  let toEye = normalize(frame.cameraPosition.xz - position.xz + vec2f(1e-4, 0.0));
  return sampleIrradiance(position + vec3f(toEye.x, 1.0, toEye.y) * 0.8, direction);
}
