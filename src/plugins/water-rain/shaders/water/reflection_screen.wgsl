// 屏幕空间反射：低中档用，不用多画一遍场景。画面外的东西反射不到，用天空顶上。
// check: SHADOW_SAMPLES=4
#include "engine/shaders/frame.wgsl"
#include "plugins/water-rain/shaders/water/medium.wgsl"

const STEPS = 28;
const REFINEMENTS = 5;
const REACH = 70.0;

struct Reflection {
  /** 已乘上查到的比例；没查到的那部分该是天空，由调用方统一补，带云的天算一次不便宜。 */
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

fn traceReflection(position: vec3f, direction: vec3f, level: f32) -> Reflection {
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
