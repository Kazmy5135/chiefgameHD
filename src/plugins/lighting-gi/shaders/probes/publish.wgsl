// 把更新好的探针写回图集，连同四周一圈边框。每个工作组写一个探针。
#include "plugins/lighting-gi/shaders/probes/texels.wgsl"

@group(1) @binding(0) var<storage, read> probeUpdates: array<u32>;
@group(1) @binding(1) var<storage, read> probeTexels: array<u32>;
@group(1) @binding(2) var irradianceOutput: texture_storage_2d_array<rgba16float, write>;
@group(1) @binding(3) var visibilityOutput: texture_storage_2d_array<rg16float, write>;

@compute @workgroup_size(16, 16)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_id) local: vec3u) {
  let address = probeAddress(probeUpdates[group.x]);
  let first = group.x * u32(PROBE_TEXEL_WORDS);
  let texel = vec2i(local.xy) - 1;

  if (all(vec2i(local.xy) < vec2i(IRRADIANCE_TEXELS + 2))) {
    let source = borderSource(texel, IRRADIANCE_TEXELS);
    let at = first + u32(source.x + source.y * IRRADIANCE_TEXELS) * 2u;
    let color = vec4f(unpack2x16float(probeTexels[at]), unpack2x16float(probeTexels[at + 1u]));
    let tile = probeTile(address.slot, IRRADIANCE_TEXELS);
    textureStore(irradianceOutput, tile + vec2i(local.xy), address.cascade, color);
  }
  let source = borderSource(texel, VISIBILITY_TEXELS);
  let at = first + u32(IRRADIANCE_COUNT) * 2u + u32(source.x + source.y * VISIBILITY_TEXELS);
  let tile = probeTile(address.slot, VISIBILITY_TEXELS);
  textureStore(visibilityOutput, tile + vec2i(local.xy), address.cascade, vec4f(unpack2x16float(probeTexels[at]), 0.0, 1.0));
}
