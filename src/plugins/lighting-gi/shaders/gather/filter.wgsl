// check: DIVISOR=4 STRIDE=2
// 沿表面做一次带空洞的模糊，几次叠起来覆盖一大片。
// 模糊半径跟着命中距离走：附近有遮挡物的地方明暗变化快，少抹一点，接触阴影才留得住。
// 需要 define STRIDE、DIVISOR。
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/math.wgsl"
#include "plugins/lighting-gi/shaders/common/guard.wgsl"
#include "plugins/lighting-gi/shaders/common/guide.wgsl"
#include "plugins/lighting-gi/shaders/common/rest.wgsl"

struct Params {
  // 歇着的格子不抹。写进历史的那一道要用：没有新光线还接着抹，接触阴影会越来越糊
  // 见 rest.wgsl
  rest: vec2f,
}

@group(1) @binding(0) var<uniform> params: Params;
@group(1) @binding(1) var source: texture_2d<f32>;
@group(1) @binding(2) var guide: texture_2d<f32>;
@group(1) @binding(3) var output: texture_storage_2d<rgba16float, write>;

// 模糊半径相对命中距离的比例，和下限（米）
const REACH = 0.25;
const SHORTEST_REACH = 0.05;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let center = unpackGuide(textureLoad(guide, id.xy, 0));
  let centerColor = textureLoad(source, id.xy, 0);
  if (center.viewDepth <= 0.0) {
    textureStore(output, id.xy, vec4f(0.0));
    return;
  }
  if (isResting(id.xy, center.historyLength, params.rest)) {
    textureStore(output, id.xy, centerColor);
    return;
  }
  let position = tilePosition(id.xy, center.viewDepth);
  // 历史还短时放宽，宁可糊一点也不要噪点
  let settled = saturate(center.historyLength / 16.0);
  let reach = max(centerColor.a * REACH, SHORTEST_REACH) * mix(3.0, 1.0, settled);
  let limit = vec2i(textureDimensions(source)) - 1;

  var sum = centerColor;
  var total = 1.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let at = vec2i(id.xy) + vec2i(x, y) * STRIDE;
      if ((x == 0 && y == 0) || any(at < vec2i(0)) || any(at > limit)) {
        continue;
      }
      let neighbor = unpackGuide(textureLoad(guide, at, 0));
      if (neighbor.viewDepth <= 0.0) {
        continue;
      }
      let offset = tilePosition(vec2u(at), neighbor.viewDepth) - position;
      let planeDistance = abs(dot(offset, center.normal)) / (0.01 * center.viewDepth + 0.01);
      let spread = dot(offset, offset) / (reach * reach);
      let weight = exp(-planeDistance - spread) * pow(saturate(dot(neighbor.normal, center.normal)), 16.0);
      sum += textureLoad(source, at, 0) * weight;
      total += weight;
    }
  }
  let blurred = sum / total;
  // 邻居的法线、深度坏了，权重跟着坏；这一格就不抹
  if (!isFiniteColor(blurred.rgb) || !isFiniteNumber(blurred.a)) {
    textureStore(output, id.xy, centerColor);
    return;
  }
  textureStore(output, id.xy, blurred);
}

fn tilePosition(tile: vec2u, viewDepth: f32) -> vec3f {
  let uv = (vec2f(tile) + 0.5) * f32(DIVISOR) * frame.inverseResolution;
  return worldFromDepth(uv, frame.near / viewDepth);
}
