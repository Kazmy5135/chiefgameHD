// check: DIVISOR=4
// check: DIVISOR=1
// 第一步：找回每格的历史，再决定这一帧要不要给它追光线。没有历史的格子先拿探针垫底，
// 刚露出来的地方不会一片噪点。需要 define DIVISOR。
#include "engine/shaders/gbuffer.wgsl"
#include "plugins/lighting-gi/shaders/common/fill_ray_queue.wgsl"
#include "plugins/lighting-gi/shaders/common/guard.wgsl"
#include "plugins/lighting-gi/shaders/common/guide.wgsl"
#include "plugins/lighting-gi/shaders/common/tile.wgsl"
#include "plugins/lighting-gi/shaders/common/rest.wgsl"
#include "plugins/lighting-gi/shaders/probes/sample.wgsl"

struct Params {
  // 历史还能不能用
  isHistoryValid: u32,
  // 见 rest.wgsl
  rest: vec2f,
}

@group(1) @binding(0) var<uniform> params: Params;
@group(1) @binding(1) var history: texture_2d<f32>;
@group(1) @binding(2) var guideHistory: texture_2d<f32>;
// rgb 已预曝光；a 是平均命中距离，拿探针垫底时不知道，记 -1
@group(1) @binding(3) var output: texture_storage_2d<rgba16float, write>;
// 这一帧的表面，和它之前积累了多少帧
@group(1) @binding(4) var guideOutput: texture_storage_2d<rgba16float, write>;
@group(1) @binding(5) var gMotion: texture_2d<f32>;

// 探针垫底时相当于已经积累了几帧
const PROBE_HISTORY = 3.0;

struct History {
  color: vec4f,
  length: f32,
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let tile = id.xy;
  if (any(tile >= textureDimensions(output))) {
    return;
  }
  let pixel = tileCenter(tile);
  if (textureLoad(gDepth, pixel, 0) == 0.0) {
    textureStore(output, tile, vec4f(0.0));
    textureStore(guideOutput, tile, vec4f(0.0));
    return;
  }
  let point = loadShadingPoint(pixel);
  var past = reproject(point);
  if (past.length <= 0.0) {
    past = History(vec4f(sampleProbes(point.position, point.normal) * frame.exposure, -1.0), PROBE_HISTORY);
  }
  textureStore(output, tile, past.color);
  textureStore(guideOutput, tile, packGuide(Guide(point.normal, point.viewDepth, past.length)));
  if (!isResting(tile, past.length, params.rest)) {
    enqueue(tile);
  }
}

// 双线性的四个邻居逐个检查，只用还在同一块表面上的
fn reproject(point: ShadingPoint) -> History {
  if (params.isHistoryValid == 0u) {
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
  // 历史坏了就当没有，这一帧拿探针垫底重新积累
  if (total < 0.01 || !isFiniteNumber(total) || !isFiniteNumber(length) || !isFiniteColor(color.rgb)) {
    return History(vec4f(0.0), 0.0);
  }
  return History(vec4f(color.rgb * frame.exposureChange, color.a) / total, length / total);
}
