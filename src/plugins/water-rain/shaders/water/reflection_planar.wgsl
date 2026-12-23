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

fn mirrorUv(clip: vec4f) -> vec2f {
  return uvFromClip(clip.xy / max(clip.w, 1e-4));
}

/** 水面上一个点往各个方向找倒影时共用的量，每个像素算一次。 */
struct ReflectionStart {
  position: vec3f,
  /** 镜像相机的位置。 */
  eye: vec3f,
  /** position 和 eye 投到倒影图上的齐次坐标。 */
  clip: vec4f,
  eyeClip: vec4f,
  /** 水面是平的时候，倒影里的东西离这里多远。 */
  travel: f32,
}

fn beginReflection(position: vec3f) -> ReflectionStart {
  let eye = mirroredPoint(frame.cameraPosition);
  let clip = look.mirrorViewProjection * vec4f(position, 1.0);
  var start = ReflectionStart(position, eye, clip, look.mirrorViewProjection * vec4f(eye, 1.0), 0.0);
  start.travel = mirrorHitDistance(start, vec3f(0.0), clip);
  return start;
}

/**
 * 从水面上的点往旁边走 offset，倒影图里那个方向实际碰到的东西离水面上的点多远。
 * clip 是走到的点投到倒影图上的齐次坐标。
 */
fn mirrorHitDistance(start: ReflectionStart, offset: vec3f, clip: vec4f) -> f32 {
  let ray = start.position + offset - start.eye;
  let size = vec2f(textureDimensions(mirrorDepth));
  let pixel = clamp(vec2i(mirrorUv(clip) * size), vec2i(0), vec2i(size) - 1);
  let depth = textureLoad(mirrorDepth, pixel, 0);
  // 相机到碰到的东西是 ray 的几倍。近平面是斜的，不能用平常的换算，从
  // depth = (eyeClip.z + t·step.z) / (eyeClip.w + t·step.w) 解出来。
  var times = SKY_DISTANCE / length(ray);
  if (depth > 0.0) {
    let step = clip - start.eyeClip;
    times = min((start.eyeClip.z - depth * start.eyeClip.w) / (depth * step.w - step.z), times);
  }
  return distance(start.eye + ray * times, start.position);
}

struct Reflection {
  /** 已乘上查到的比例；没查到的那部分由调用方拿 unseenReflection 统一补一次。 */
  color: vec3f,
  missing: f32,
  /** 倒影里的东西离水面多远。 */
  distance: f32,
}

/** gap 是相邻两个样本的方向差多少弧度，这一段竖着抹平，不然很亮的小东西会漏成一粒粒的。 */
fn traceReflection(start: ReflectionStart, direction: vec3f, gap: f32) -> Reflection {
  // 先按平水面猜距离，再用猜到的点修正两次。
  let step = look.mirrorViewProjection * vec4f(direction, 0.0);
  var travel = start.travel;
  for (var i = 0; i < 2; i++) {
    travel = mirrorHitDistance(start, direction * travel, start.clip + step * travel);
  }
  let uv = mirrorUv(start.clip + step * travel);
  // 出了图先接着用边上的颜色：天接着天，铜壁接着铜壁；越往外越糊，离得远了才算没查到。
  let outside = length(max(abs(uv - 0.5) - 0.5, vec2f(0.0)));
  let blur = exp2(outside * 12.0) / vec2f(textureDimensions(mirrorColor));
  // 镜像相机没有侧倾，方向上下差多少就是图上竖着差多少；快到边时收窄，取样才不会绕到图的另一头。
  let zoom = look.mirrorViewProjection;
  let smear = gap * 0.5 * length(vec3f(zoom[0].y, zoom[1].y, zoom[2].y));
  let room = 2.0 * max(0.5 - abs(uv.y - 0.5), 0.0);
  let seen = textureSampleGrad(mirrorColor, anisotropicRepeat, clamp(uv, vec2f(0.001), vec2f(0.999)),
    vec2f(blur.x, 0.0), vec2f(0.0, max(min(smear, room), blur.y))).rgb;
  let inside = 1.0 - smoothstep(0.1, 0.4, outside);
  return Reflection(seen * inside, 1.0 - inside, travel);
}

/** 倒影图外面是什么：查那个方向的平均亮度。封闭的筒里是铜壁，露天是天，不能一律补天空。 */
fn unseenReflection(position: vec3f, direction: vec3f) -> vec3f {
  return sampleIrradiance(openAirAbove(position), direction);
}
