#include "engine/shaders/fog.wgsl"
#include "engine/shaders/indirect.wgsl"
#include "engine/shaders/lights.wgsl"
@group(1) @binding(0) var output: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = vec3f(textureDimensions(output));
  let c = (vec3f(id) + 0.5) / size;
  let d = depthFromFogSlice(c.z);
  let t = exp(-frame.fogDensity * d);
  let ambient = sampleIrradiance(vec3f(0.0), vec3f(0.0, 1.0, 0.0)) * frame.fogColor * 3.0;
  textureStore(output, id, vec4f(ambient * (1.0 - t), t));
}
