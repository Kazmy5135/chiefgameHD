// 把探针重采样成一整块 L1 辐照度体，给雾、粒子、水面、半透明物用。格式见 engine/shaders/indirect.wgsl。
#include "plugins/lighting-gi/shaders/probes/sample.wgsl"

struct Params {
  origin: vec3f,
  voxelSize: f32,
  // 这一帧从第几层起、隔几层算一层
  firstLayer: u32,
  layerStride: u32,
}

@group(1) @binding(0) var<uniform> params: Params;
@group(1) @binding(1) var outputR: texture_storage_3d<rgba16float, write>;
@group(1) @binding(2) var outputG: texture_storage_3d<rgba16float, write>;
@group(1) @binding(3) var outputB: texture_storage_3d<rgba16float, write>;

// 朝六个方向的表面各反射出多少光，顺序是 ±x ±y ±z
struct SixSides {
  positive: mat3x3f,
  negative: mat3x3f,
}

@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) invocation: vec3u) {
  let id = vec3u(invocation.xy, invocation.z * params.layerStride + params.firstLayer);
  let position = params.origin + (vec3f(id) + 0.5) * params.voxelSize;
  let sides = sampleSixSides(position);
  // 正负之差是方向系数，总平均是常数项。转置之后每行变成一种颜色
  let slope = transpose(sides.positive - sides.negative) * 0.5;
  let sum = transpose(sides.positive + sides.negative);
  textureStore(outputR, id, vec4f(slope[0], dot(sum[0], vec3f(1.0)) / 6.0));
  textureStore(outputG, id, vec4f(slope[1], dot(sum[1], vec3f(1.0)) / 6.0));
  textureStore(outputB, id, vec4f(slope[2], dot(sum[2], vec3f(1.0)) / 6.0));
}

// 相当于朝六个方向各调一次 sampleProbes；空中的点不用沿法线推开，遮挡只需要查一遍
fn sampleSixSides(position: vec3f) -> SixSides {
  let axes = mat3x3f(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0);
  var sum = SixSides();
  var total = 0.0;
  var remaining = 1.0;
  for (var cascade = 0u; cascade < u32(PROBE_CASCADES) && remaining >= 0.02; cascade++) {
    let coverage = cascadeCoverage(cascade, position);
    if (coverage <= 0.0) {
      continue;
    }
    var found = SixSides();
    var seen = 0.0;
    for (var i = 0u; i < 8u; i++) {
      let corner = probeCorner(cascade, position, i);
      let weight = cornerWeight(corner, 1.0);
      if (weight <= 0.0) {
        continue;
      }
      for (var axis = 0; axis < 3; axis++) {
        found.positive[axis] += probeColor(cascade, corner.slot, axes[axis]) * weight;
        found.negative[axis] += probeColor(cascade, corner.slot, -axes[axis]) * weight;
      }
      seen += weight;
    }
    if (seen < LEAST_TOTAL_WEIGHT) {
      continue;
    }
    let confidence = smoothstep(0.0, 0.12, seen);
    let weight = remaining * coverage * max(confidence, FALLBACK_WEIGHT);
    sum.positive += found.positive * (weight / seen);
    sum.negative += found.negative * (weight / seen);
    total += weight;
    remaining *= 1.0 - coverage * confidence;
  }
  if (total <= 0.0) {
    for (var axis = 0; axis < 3; axis++) {
      sum.positive[axis] = withoutProbes(position, axes[axis]);
      sum.negative[axis] = withoutProbes(position, -axes[axis]);
    }
    return sum;
  }
  return SixSides(sum.positive * (1.0 / total), sum.negative * (1.0 / total));
}
