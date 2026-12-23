// 第三步：把这一帧追到的并进历史。这一帧歇着的格子原样留用历史。
#include "plugins/lighting-gi/shaders/common/guide.wgsl"
#include "plugins/lighting-gi/shaders/common/rest.wgsl"

struct Params {
  // 最多积累多少帧
  longestHistory: f32,
  // 见 rest.wgsl
  rest: vec2f,
}

@group(1) @binding(0) var<uniform> params: Params;
@group(1) @binding(1) var traced: texture_2d<f32>;
@group(1) @binding(2) var past: texture_2d<f32>;
@group(1) @binding(3) var pastGuide: texture_2d<f32>;
@group(1) @binding(4) var output: texture_storage_2d<rgba16float, write>;
@group(1) @binding(5) var guideOutput: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let tile = id.xy;
  let kept = textureLoad(past, tile, 0);
  let guide = textureLoad(pastGuide, tile, 0);
  let surface = unpackGuide(guide);
  if (surface.viewDepth <= 0.0 || isResting(tile, surface.historyLength, params.rest)) {
    textureStore(output, tile, kept);
    textureStore(guideOutput, tile, guide);
    return;
  }
  let sampled = textureLoad(traced, tile, 0);
  let length = min(surface.historyLength + 1.0, params.longestHistory);
  let known = vec4f(kept.rgb, select(kept.a, sampled.a, kept.a < 0.0));
  textureStore(output, tile, mix(known, sampled, 1.0 / length));
  textureStore(guideOutput, tile, packGuide(Guide(surface.normal, surface.viewDepth, length)));
}
