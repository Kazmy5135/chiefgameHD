// 每个像素从探针取漫反射间接光，已预曝光，未乘底色。
#include "engine/shaders/gbuffer.wgsl"
#include "plugins/lighting-gi/shaders/probes/sample.wgsl"

@group(1) @binding(0) var output: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let pixel = id.xy;
  if (textureLoad(gDepth, pixel, 0) == 0.0) {
    textureStore(output, pixel, vec4f(0.0));
    return;
  }
  let point = loadShadingPoint(pixel);
  textureStore(output, pixel, vec4f(sampleProbes(point.position, point.normal) * frame.exposure, 1.0));
}
