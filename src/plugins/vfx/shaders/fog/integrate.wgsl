// 体素雾第二步：从相机往远处逐层累加，得到「走到这个距离为止」的散射光和透过率。
#include "engine/shaders/fog.wgsl"

@group(1) @binding(0) var medium: texture_3d<f32>;
@group(1) @binding(1) var output: texture_storage_3d<rgba16float, write>;

@compute @workgroup_size(8, 8, 1)
fn integrateFog(@builtin(global_invocation_id) column: vec3u) {
  let size = textureDimensions(output);
  if (any(column.xy >= size.xy)) {
    return;
  }
  // 画面边上的视线是斜的，同样的深度走的路更长
  let uv = (vec2f(column.xy) + 0.5) / vec2f(size.xy);
  let forward = -vec3f(frame.view[0].z, frame.view[1].z, frame.view[2].z);
  let slant = 1.0 / dot(cameraRay(uv), forward);

  var light = vec3f(0.0);
  var transmittance = 1.0;
  var previousDepth = 0.0;
  for (var z = 0u; z < size.z; z++) {
    // 采样落在体素正中，所以累加到这一层的正中
    let depth = depthFromFogSlice((f32(z) + 0.5) / f32(size.z));
    let sample = textureLoad(medium, vec3u(column.xy, z), 0);
    let length = (depth - previousDepth) * slant;
    let passed = exp(-sample.a * length);
    // 这一层里自己散射的光也会被自己挡掉一部分，按解析解积分，层再厚也不会过亮
    let contribution = select(sample.rgb * (1.0 - passed) / max(sample.a, 1e-6), sample.rgb * length, sample.a < 1e-5);
    light += contribution * transmittance;
    transmittance *= passed;
    previousDepth = depth;
    textureStore(output, vec3u(column.xy, z), vec4f(light, transmittance));
  }
}
