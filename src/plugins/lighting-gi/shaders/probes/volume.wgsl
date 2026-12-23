// 把探针重采样成一整块 L1 辐照度体，给雾、粒子、水面、半透明物用。格式见 engine/shaders/indirect.wgsl。
#include "plugins/lighting-gi/shaders/probes/sample.wgsl"

struct Params {
  origin: vec3f,
  voxelSize: f32,
}

@group(1) @binding(0) var<uniform> params: Params;
@group(1) @binding(1) var outputR: texture_storage_3d<rgba16float, write>;
@group(1) @binding(2) var outputG: texture_storage_3d<rgba16float, write>;
@group(1) @binding(3) var outputB: texture_storage_3d<rgba16float, write>;

@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let position = params.origin + (vec3f(id) + 0.5) * params.voxelSize;
  // 六个方向各取一次，正负之差是方向系数，总平均是常数项
  let positive = mat3x3f(
    sampleProbes(position, vec3f(1.0, 0.0, 0.0)),
    sampleProbes(position, vec3f(0.0, 1.0, 0.0)),
    sampleProbes(position, vec3f(0.0, 0.0, 1.0)),
  );
  let negative = mat3x3f(
    sampleProbes(position, vec3f(-1.0, 0.0, 0.0)),
    sampleProbes(position, vec3f(0.0, -1.0, 0.0)),
    sampleProbes(position, vec3f(0.0, 0.0, -1.0)),
  );
  // 转置之后每行变成一种颜色
  let slope = transpose(positive - negative) * 0.5;
  let sum = transpose(positive + negative);
  textureStore(outputR, id, vec4f(slope[0], dot(sum[0], vec3f(1.0)) / 6.0));
  textureStore(outputG, id, vec4f(slope[1], dot(sum[1], vec3f(1.0)) / 6.0));
  textureStore(outputB, id, vec4f(slope[2], dot(sum[2], vec3f(1.0)) / 6.0));
}
