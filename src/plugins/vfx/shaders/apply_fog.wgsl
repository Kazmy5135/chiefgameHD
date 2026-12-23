#include "engine/shaders/fog.wgsl"
#include "engine/shaders/gbuffer.wgsl"
@group(1) @binding(0) var source: texture_2d<f32>;
@group(1) @binding(1) var output: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let color = textureLoad(source, id.xy, 0).rgb;
  let depth = textureLoad(gDepth, id.xy, 0);
  let fogged = applyFog(color, pixelUv(id.xy), viewDepthFromDepth(depth));
  textureStore(output, id.xy, vec4f(select(color, fogged, depth > 0.0), 1.0));
}
