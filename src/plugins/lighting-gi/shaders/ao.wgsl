#include "engine/shaders/gbuffer.wgsl"
struct Params { radius: f32, valid: f32 }
@group(1) @binding(0) var output: texture_storage_2d<r8unorm, write>;
@group(1) @binding(1) var historyOutput: texture_storage_2d<r8unorm, write>;
@group(1) @binding(2) var previous: texture_2d<f32>;
@group(1) @binding(3) var<uniform> params: Params;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let point = loadShadingPoint(id.xy * 2u);
  var open = 0.0;
  for (var i = 0u; i < 8u; i++) {
    let a = f32(i) * 0.785;
    let p = point.position + (point.normal + 0.7 * vec3f(cos(a), 0.0, sin(a))) * params.radius * 0.5;
    let clip = frame.viewProjection * vec4f(p, 1.0);
    let d = textureLoad(gDepth, vec2u(uvFromClip(clip.xy / clip.w) * frame.resolution), 0);
    open += select(0.0, 0.125, clip.z / clip.w >= d);
  }
  let v = mix(open, textureLoad(previous, id.xy, 0).r, 0.8 * params.valid);
  textureStore(output, id.xy, vec4f(v));
  textureStore(historyOutput, id.xy, vec4f(v));
}
