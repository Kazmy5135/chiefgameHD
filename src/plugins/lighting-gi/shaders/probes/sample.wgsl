// 查询探针。返回白色漫反射表面反射出的间接光，尼特，未预曝光。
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
// 权重加起来比这还小，就当周围没有探针。权重是可见度的好几次方，会小到单精度的下限 1e-38 以下：
// 那样的数和零比算大于零，拿去除却可能被显卡当成零，除出无穷大
const LEAST_TOTAL_WEIGHT = 1e-30;

// 同一点朝两个方向各收到多少光。遮挡只查一遍，比分开查便宜
struct ProbeLight {
  // 朝表面法线
  facing: vec3f,
  // 朝另外指定的方向
  toward: vec3f,
}

struct CascadeSample {
  light: ProbeLight,
  // 周围有多少探针真的看得见这一点，0–1
  confidence: f32,
  // 周围的探针都还没有内容，或者一个都看不见
  isEmpty: bool,
}

// 贴在表面上的一点，按它自己的法线查
fn sampleProbes(position: vec3f, normal: vec3f) -> vec3f {
  return sampleProbesToward(position, normal, normal).facing;
}

// 贴在表面上的一点，查从 direction 那边来的光。normal 必须是真正的法线：取样点靠它推离表面，
// 换成别的方向，薄铁皮背面的探针就会漏过来
fn sampleProbesToward(position: vec3f, normal: vec3f, direction: vec3f) -> ProbeLight {
  var sum = ProbeLight();
  var total = 0.0;
  var remaining = 1.0;
  for (var cascade = 0u; cascade < u32(PROBE_CASCADES); cascade++) {
    let coverage = cascadeCoverage(cascade, position);
    if (coverage <= 0.0) {
      continue;
    }
    let found = sampleCascade(cascade, position, normal, direction);
    if (found.isEmpty) {
      continue;
    }
    let weight = remaining * coverage * max(found.confidence, FALLBACK_WEIGHT);
    sum.facing += found.light.facing * weight;
    sum.toward += found.light.toward * weight;
    total += weight;
    remaining *= 1.0 - coverage * found.confidence;
    if (remaining < 0.02) {
      break;
    }
  }
  if (total <= 0.0) {
    return ProbeLight(withoutProbes(position, normal), withoutProbes(position, direction));
  }
  return ProbeLight(sum.facing / total, sum.toward / total);
}

// 查不到探针时的光。网格外面是开阔地，用天空；网格里面是探针还没算到，先当作没有光，
// 否则切镜头后的头几圈会把天光弹进封闭的屋子，要很久才退干净
fn withoutProbes(position: vec3f, direction: vec3f) -> vec3f {
  return skyGradient(direction) * (1.0 - cascadeCoverage(u32(PROBE_CASCADES) - 1u, position));
}

fn cascadeCoverage(cascade: u32, position: vec3f) -> f32 {
  let grid = probeGrid.cascades[cascade];
  let cell = position / grid.w - grid.xyz;
  let edge = min(cell, vec3f(PROBE_COUNTS - 1) - cell);
  return saturate(min(edge.x, min(edge.y, edge.z)) / CASCADE_FADE_CELLS);
}

fn sampleCascade(cascade: u32, position: vec3f, normal: vec3f, direction: vec3f) -> CascadeSample {
  let biased = position + normal * PROBE_NORMAL_BIAS * probeSpacing(cascade);
  var light = ProbeLight();
  var total = 0.0;
  for (var i = 0u; i < 8u; i++) {
    let corner = probeCorner(cascade, biased, i);
    if (corner.share <= 0.0) {
      continue;
    }
    // 背对着的探针少算一些，但不能归零：墙角处可能只剩它
    // 探针可能正好落在表面上，和这一点重合，所以不能直接 normalize
    let toProbe = corner.position - position;
    let facing = dot(toProbe / max(length(toProbe), 1e-5), normal) * 0.5 + 0.5;
    let weight = cornerWeight(corner, facing * facing + 0.1);
    light.facing += probeColor(cascade, corner.slot, normal) * weight;
    light.toward += probeColor(cascade, corner.slot, direction) * weight;
    total += weight;
  }
  if (total < LEAST_TOTAL_WEIGHT) {
    return CascadeSample(ProbeLight(), 0.0, true);
  }
  light = ProbeLight(light.facing / total, light.toward / total);
  return CascadeSample(light, smoothstep(0.0, 0.12, total), false);
}

// 取样点周围八个探针之一
struct ProbeCorner {
  slot: vec3i,
  position: vec3f,
  // 三线性插值的份额；0 表示这个探针不能用
  share: f32,
  // 看不看得见取样点，0–1
  visible: f32,
}

fn probeCorner(cascade: u32, position: vec3f, index: u32) -> ProbeCorner {
  let spacing = probeSpacing(cascade);
  let base = vec3i(probeGrid.cascades[cascade].xyz);
  let cell = position / spacing;
  let blend = fract(cell);
  let offset = vec3i(vec3u(index, index >> 1u, index >> 2u) & vec3u(1u));
  let probe = clamp(vec3i(floor(cell)) + offset, base, base + PROBE_COUNTS - 1);
  let slot = wrapCell(probe);
  let state = probeStates[probeIndex(cascade, slot)];
  if (state.w <= 0.0) {
    return ProbeCorner(slot, vec3f(0.0), 0.0, 0.0);
  }
  let probePosition = vec3f(probe) * spacing + state.xyz;
  let share = mix(1.0 - blend, blend, vec3f(offset));
  let visible = probeSees(cascade, slot, position - probePosition);
  return ProbeCorner(slot, probePosition, share.x * share.y * share.z + 1e-4, visible);
}

fn cornerWeight(corner: ProbeCorner, facing: f32) -> f32 {
  let weight = facing * corner.visible;
  // 极小的权重再压低，免得几乎看不见的探针把光漏过来
  return weight * smoothstep(0.0, 0.1, weight) * corner.share;
}

fn probeColor(cascade: u32, slot: vec3i, direction: vec3f) -> vec3f {
  let uv = probeTexel(slot, direction, IRRADIANCE_TEXELS) / vec2f(textureDimensions(probeIrradiance));
  return textureSampleLevel(probeIrradiance, linearClamp, uv, cascade, 0.0).rgb;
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
