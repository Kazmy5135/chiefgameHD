// check: DIVISOR=4
// check: DIVISOR=1
// 把这一帧的结果并进历史。没有历史的像素先拿探针垫底，刚露出来的地方不会一片噪点。
// 需要 define DIVISOR。
#include "engine/shaders/gbuffer.wgsl"
#include "plugins/lighting-gi/shaders/common/gi_frame.wgsl"
#include "plugins/lighting-gi/shaders/common/guide.wgsl"
#include "plugins/lighting-gi/shaders/common/tile.wgsl"
#include "plugins/lighting-gi/shaders/probes/sample.wgsl"

struct Params {
  // 最多积累多少帧；历史无效时为 0
  longestHistory: f32,
}

@group(1) @binding(0) var<uniform> params: Params;
@group(1) @binding(1) var current: texture_2d<f32>;
@group(1) @binding(2) var guide: texture_2d<f32>;
@group(1) @binding(3) var history: texture_2d<f32>;
@group(1) @binding(4) var guideHistory: texture_2d<f32>;
@group(1) @binding(5) var output: texture_storage_2d<rgba16float, write>;
@group(1) @binding(6) var guideOutput: texture_storage_2d<rgba16float, write>;
@group(1) @binding(7) var gMotion: texture_2d<f32>;

// 探针垫底时相当于已经积累了几帧
const PROBE_HISTORY = 3.0;

struct History {
  color: vec4f,
  length: f32,
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let surface = unpackGuide(textureLoad(guide, id.xy, 0));
  if (surface.viewDepth <= 0.0) {
    textureStore(output, id.xy, vec4f(0.0));
    textureStore(guideOutput, id.xy, vec4f(0.0));
    return;
  }
  let sampled = textureLoad(current, id.xy, 0);
  let point = loadShadingPoint(tileCenter(id.xy));
  var past = reproject(point);
  if (past.length <= 0.0) {
    let cached = sampleProbes(point.position, point.normal) * frame.exposure;
    past = History(vec4f(cached, sampled.a), PROBE_HISTORY);
  }
  let length = min(past.length + 1.0, max(params.longestHistory, PROBE_HISTORY + 1.0));
  textureStore(output, id.xy, mix(past.color, sampled, 1.0 / length));
  textureStore(guideOutput, id.xy, packGuide(Guide(surface.normal, surface.viewDepth, length)));
}

// 双线性的四个邻居逐个检查，只用还在同一块表面上的
fn reproject(point: ShadingPoint) -> History {
  if (params.longestHistory <= 0.0) {
    return History(vec4f(0.0), 0.0);
  }
  let size = vec2f(textureDimensions(history));
  let uv = point.uv - textureLoad(gMotion, vec2u(point.pixel), 0).xy;
  let expectedDepth = (frame.previousViewProjection * vec4f(point.position, 1.0)).w;
  let expected = Guide(point.normal, expectedDepth, 0.0);
  let slope = saturate(dot(point.normal, point.view));
  let texel = uv * size - 0.5;
  let corner = floor(texel);
  let blend = texel - corner;

  var color = vec4f(0.0);
  var length = 0.0;
  var total = 0.0;
  for (var i = 0u; i < 4u; i++) {
    let offset = vec2f(f32(i & 1u), f32(i >> 1u));
    let at = corner + offset;
    if (any(at < vec2f(0.0)) || any(at >= size)) {
      continue;
    }
    let candidate = unpackGuide(textureLoad(guideHistory, vec2u(at), 0));
    if (!isSameSurface(expected, candidate, slope)) {
      continue;
    }
    let share = mix(1.0 - blend, blend, offset);
    let weight = share.x * share.y + 1e-3;
    color += textureLoad(history, vec2u(at), 0) * weight;
    length += candidate.historyLength * weight;
    total += weight;
  }
  if (total < 0.01) {
    return History(vec4f(0.0), 0.0);
  }
  return History(vec4f(color.rgb * giFrame.exposureChange, color.a) / total, length / total);
}
