// 查询探针。返回朝 normal 的白色漫反射表面反射出的间接光，尼特，未预曝光。
// 占用组 1 的 50–52 号绑定。
#include "plugins/lighting-gi/shaders/probes/grid.wgsl"
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/sky.wgsl"

@group(1) @binding(50) var probeIrradiance: texture_2d_array<f32>;
// 到最近表面的距离和距离平方的均值
@group(1) @binding(51) var probeVisibility: texture_2d_array<f32>;
// xyz：为避开墙体挪了多少米；w：更新过几次，0 还没有内容，负数在实心体里
@group(1) @binding(52) var<storage, read> probeStates: array<vec4f>;

// 取样点沿法线推出去多远，以间距为单位。让几厘米厚的铁皮两侧分得开
const PROBE_NORMAL_BIAS = 0.25;
// 靠外的这几格逐渐过渡到更大的一层
const CASCADE_FADE_CELLS = 2.0;
// 一个探针都看不见时仍保留的最低权重，只决定没有别的选择时取谁
const FALLBACK_WEIGHT = 1e-3;

struct CascadeSample {
  color: vec3f,
  // 周围有多少探针真的看得见这一点，0–1
  confidence: f32,
  // 周围的探针都还没有内容
  isEmpty: bool,
}

fn sampleProbes(position: vec3f, normal: vec3f) -> vec3f {
  var sum = vec3f(0.0);
  var total = 0.0;
  var remaining = 1.0;
  for (var cascade = 0u; cascade < u32(PROBE_CASCADES); cascade++) {
    let coverage = cascadeCoverage(cascade, position);
    if (coverage <= 0.0) {
      continue;
    }
    let found = sampleCascade(cascade, position, normal);
    if (found.isEmpty) {
      continue;
    }
    let weight = remaining * coverage * max(found.confidence, FALLBACK_WEIGHT);
    sum += found.color * weight;
    total += weight;
    remaining *= 1.0 - coverage * found.confidence;
    if (remaining < 0.02) {
      break;
    }
  }
  if (total <= 0.0) {
    return skyGradient(normal);
  }
  return sum / total;
}

fn cascadeCoverage(cascade: u32, position: vec3f) -> f32 {
  let grid = probeGrid.cascades[cascade];
  let cell = position / grid.w - grid.xyz;
  let edge = min(cell, vec3f(PROBE_COUNTS - 1) - cell);
  return saturate(min(edge.x, min(edge.y, edge.z)) / CASCADE_FADE_CELLS);
}

fn sampleCascade(cascade: u32, position: vec3f, normal: vec3f) -> CascadeSample {
  let spacing = probeSpacing(cascade);
  let biased = position + normal * PROBE_NORMAL_BIAS * spacing;
  let base = vec3i(probeGrid.cascades[cascade].xyz);
  let cell = biased / spacing;
  let corner = vec3i(floor(cell));
  let blend = cell - floor(cell);

  var color = vec3f(0.0);
  var total = 0.0;
  for (var i = 0; i < 8; i++) {
    let offset = vec3i(i & 1, (i >> 1) & 1, (i >> 2) & 1);
    let probe = clamp(corner + offset, base, base + PROBE_COUNTS - 1);
    let slot = wrapCell(probe);
    let state = probeStates[probeIndex(cascade, slot)];
    if (state.w <= 0.0) {
      continue;
    }
    let probePosition = vec3f(probe) * spacing + state.xyz;
    let share = mix(1.0 - blend, blend, vec3f(offset));
    // 背对着的探针少算一些，但不能归零：墙角处可能只剩它
    let facing = dot(normalize(probePosition - position), normal) * 0.5 + 0.5;
    var weight = facing * facing + 0.1;
    weight *= probeSees(cascade, slot, biased - probePosition);
    // 极小的权重再压低，免得几乎看不见的探针把光漏过来
    weight *= smoothstep(0.0, 0.1, weight);
    weight *= share.x * share.y * share.z + 1e-4;

    let texel = probeTexel(slot, normal, IRRADIANCE_TEXELS);
    let uv = texel / vec2f(textureDimensions(probeIrradiance));
    color += textureSampleLevel(probeIrradiance, linearClamp, uv, cascade, 0.0).rgb * weight;
    total += weight;
  }
  if (total <= 0.0) {
    return CascadeSample(vec3f(0.0), 0.0, true);
  }
  return CascadeSample(color / total, smoothstep(0.0, 0.12, total), false);
}

// 探针和取样点之间有没有遮挡：拿存下的距离分布做切比雪夫估计
fn probeSees(cascade: u32, slot: vec3i, offset: vec3f) -> f32 {
  let distance = length(offset);
  let texel = probeTexel(slot, offset / max(distance, 1e-5), VISIBILITY_TEXELS);
  let uv = texel / vec2f(textureDimensions(probeVisibility));
  let moments = textureSampleLevel(probeVisibility, linearClamp, uv, cascade, 0.0).rg;
  let behind = distance - moments.x;
  if (behind <= 0.0) {
    return 1.0;
  }
  let variance = abs(moments.y - moments.x * moments.x);
  let visible = variance / (variance + behind * behind);
  return visible * visible * visible;
}
