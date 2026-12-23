// 平面反射：镜像相机画了一张倒影，按每个像素自己的水面朝向去查。
// 直接拿法线去偏移贴图会糊成一片；这里真的算反射光线打到多远，倒影才会被波纹断开、竖着拉长。
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/indirect.wgsl"
#include "plugins/water-rain/shaders/lib/open_air.wgsl"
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
  // 出了图先接着用边上的颜色：天接着天，铜壁接着铜壁；越往外越糊，离得远了才算没查到。
  let outside = length(max(abs(uv - 0.5) - 0.5, vec2f(0.0)));
  let seen = textureSampleLevel(mirrorColor, linearClamp, uv, level + outside * 12.0).rgb;
  let inside = 1.0 - smoothstep(0.1, 0.4, outside);
  return Reflection(seen * inside, 1.0 - inside, travel);
}

/** 倒影图外面是什么：查那个方向的平均亮度。封闭的筒里是铜壁，露天是天，不能一律补天空。 */
fn unseenReflection(position: vec3f, direction: vec3f) -> vec3f {
  return sampleIrradiance(openAirAbove(position), direction);
}
