// 屏幕空间反射：低中档用，不用多画一遍场景。画面外的东西反射不到，用天空顶上。
// check: SHADOW_SAMPLES=4
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/color.wgsl"
#include "engine/shaders/sky.wgsl"
#include "plugins/water-rain/shaders/water/medium.wgsl"

const STEPS = 28;
const REFINEMENTS = 5;
const REACH = 70.0;

struct Reflection {
  /** 已乘上查到的比例；没查到的那部分由调用方拿 unseenReflection 统一补一次。 */
  color: vec3f,
  missing: f32,
  /** 倒影里的东西离水面多远。 */
  distance: f32,
}

/** 光线上的点比画面里那里的东西更远多少；画面外返回负数。 */
fn depthBehind(point: vec3f) -> f32 {
  let uv = screenUv(point);
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) {
    return -1.0;
  }
  let scene = sceneBehind(vec2i(uv * vec2f(textureDimensions(sceneDepth))), uv);
  return distance(point, frame.cameraPosition) - distance(scene, frame.cameraPosition);
}

/** 和平面反射同一个写法；这里每个方向都从头走，没有可以共用的。 */
struct ReflectionStart {
  position: vec3f,
}

fn beginReflection(position: vec3f) -> ReflectionStart {
  return ReflectionStart(position);
}

fn traceReflection(start: ReflectionStart, direction: vec3f, level: f32) -> Reflection {
  let position = start.position;
  var previous = 0.0;
  for (var i = 1; i <= STEPS; i++) {
    let ratio = f32(i) / f32(STEPS);
    let travel = REACH * ratio * ratio;
    let behind = depthBehind(position + direction * travel);
    // 落后太多说明是从前景物体背后穿过去的，不算碰到。
    if (behind > 0.0 && behind < (travel - previous) * 1.5 + 0.1) {
      var near = previous;
      var far = travel;
      for (var j = 0; j < REFINEMENTS; j++) {
        let middle = (near + far) * 0.5;
        if (depthBehind(position + direction * middle) > 0.0) { far = middle; } else { near = middle; }
      }
      let uv = screenUv(position + direction * far);
      let border = min(min(uv.x, uv.y), min(1.0 - uv.x, 1.0 - uv.y));
      let color = textureSampleLevel(background, linearClamp, uv, 0.0).rgb;
      let inside = smoothstep(0.0, 0.08, border);
      return Reflection(color * inside, 1.0 - inside, far);
    }
    previous = travel;
  }
  return Reflection(vec3f(0.0), 1.0, REACH);
}

/** 屏幕外的东西：大半是天，照这里能见到多少天空打折，筒里和檐下就不会发白。 */
fn unseenReflection(position: vec3f, direction: vec3f) -> vec3f {
  let sky = skyRadiance(direction) * frame.exposure;
  let arriving = sampleIrradiance(openAirAbove(position), direction);
  let visible = luminance(arriving) / max(luminance(sky), 1e-6);
  return mix(arriving, sky, smoothstep(0.35, 0.8, visible));
}
