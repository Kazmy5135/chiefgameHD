// check: RAYS_PER_PROBE=64
// check: RAYS_PER_PROBE=256
// 每个工作组负责一个探针：把这一圈光线并进它的亮度图和距离图，顺便决定要不要把探针挪开墙体。
// 图集不能边读边写，所以结果先放进 probeTexels，由 publish.wgsl 写回去。
#include "plugins/lighting-gi/shaders/common/guard.wgsl"
#include "plugins/lighting-gi/shaders/probes/faults.wgsl"
#include "plugins/lighting-gi/shaders/probes/rays.wgsl"
#include "plugins/lighting-gi/shaders/probes/grid.wgsl"
#include "plugins/lighting-gi/shaders/probes/texels.wgsl"
#include "engine/shaders/color.wgsl"
#include "engine/shaders/frame.wgsl"

struct Params {
  // 每层探针更新一次时，新结果占多少。更新越稀占得越多，各层跟上天气的快慢才一致
  blendWeights: vec4f,
}

@group(1) @binding(0) var<uniform> params: Params;
@group(1) @binding(1) var<storage, read> probeUpdates: array<u32>;
@group(1) @binding(2) var<storage, read> probeHits: array<vec4f>;
@group(1) @binding(3) var<storage, read_write> probeTexels: array<u32>;
@group(1) @binding(4) var<storage, read_write> probeStates: array<vec4f>;
@group(1) @binding(5) var probeIrradiance: texture_2d_array<f32>;
@group(1) @binding(6) var probeVisibility: texture_2d_array<f32>;
@group(1) @binding(7) var<storage, read_write> faultLog: FaultLog;

// 格式和 probes/faultLog.ts 一致
struct FaultLog {
  // 一共坏了几条，可以比记下来的多
  count: atomic<u32>,
  entries: array<FaultEntry>,
}

struct FaultEntry {
  // 打中的位置
  position: vec3f,
  distance: f32,
  fault: vec3f,
}

// 前几次更新用来找位置，期间不积累
const PLACEMENT_UPDATES = 3.0;
// 场景大多不动，距离图积累得更久，遮挡判断才稳
const VISIBILITY_WEIGHT = 0.03;
// 距离图的波瓣宽窄
const VISIBILITY_SHARPNESS = 50.0;
// 一次更新最多按旧值的几倍算。偶尔一条光线从细缝里看见天，会把整个探针点亮再慢慢暗下去；
// 真的变亮时每次更新都亮，照样很快跟上
const LARGEST_JUMP = 3.0;
// 旧值很暗时至少允许跳到这么亮，已预曝光
const SMALLEST_JUMP = 0.002;
// 探针最亮存到纯白的这么多倍，再亮画面上也看不出差别。
// 存进去的要好几秒才暗得下来，不封顶的话，一瞬间算错就要白屏半分钟
const BRIGHTEST_PROBE = 16.0;
const GROUP_SIZE = 64;

var<workgroup> hits: array<vec4f, RAYS_PER_PROBE>;
var<workgroup> directions: array<vec3f, RAYS_PER_PROBE>;

@compute @workgroup_size(GROUP_SIZE)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) invocation: u32) {
  let probe = probeUpdates[group.x];
  let rays = probeRays(probe, frame.frameIndex);
  for (var ray = invocation; ray < u32(RAYS_PER_PROBE); ray += u32(GROUP_SIZE)) {
    directions[ray] = probeRayDirection(rays, ray);
    var hit = probeHits[group.x * u32(RAYS_PER_PROBE) + ray];
    if (isFault(hit.rgb)) {
      logFault(probe, directions[ray], hit);
      hit = vec4f(0.0, 0.0, 0.0, hit.a);
    }
    hits[ray] = hit;
  }
  workgroupBarrier();

  let address = probeAddress(probe);
  let age = abs(probeStates[probe].w) + 1.0;
  let accumulated = max(age - PLACEMENT_UPDATES, 1.0);
  let output = group.x * u32(PROBE_TEXEL_WORDS);
  for (var texel = invocation; texel < u32(IRRADIANCE_COUNT + VISIBILITY_COUNT); texel += u32(GROUP_SIZE)) {
    if (texel < u32(IRRADIANCE_COUNT)) {
      let weight = max(params.blendWeights[address.cascade], 1.0 / accumulated);
      let color = blendIrradiance(address, i32(texel), weight);
      probeTexels[output + texel * 2u] = pack2x16float(color.rg);
      probeTexels[output + texel * 2u + 1u] = pack2x16float(vec2f(color.b, 1.0));
    } else {
      let local = texel - u32(IRRADIANCE_COUNT);
      let weight = max(VISIBILITY_WEIGHT, 1.0 / accumulated);
      let moments = blendVisibility(address, i32(local), weight);
      probeTexels[output + u32(IRRADIANCE_COUNT) * 2u + local] = pack2x16float(moments);
    }
  }
  if (invocation == 0u) {
    probeStates[probe] = updateState(probeStates[probe].xyz, age, probeSpacing(address.cascade));
  }
}

fn logFault(probe: u32, direction: vec3f, hit: vec4f) {
  let index = atomicAdd(&faultLog.count, 1u);
  if (index >= arrayLength(&faultLog.entries)) {
    return;
  }
  let address = probeAddress(probe);
  let origin = vec3f(address.cell) * probeSpacing(address.cascade) + probeStates[probe].xyz;
  faultLog.entries[index] = FaultEntry(origin + direction * hit.a, hit.a, hit.rgb);
}

fn blendIrradiance(address: ProbeAddress, texel: i32, steadyWeight: f32) -> vec3f {
  let local = vec2i(texel % IRRADIANCE_TEXELS, texel / IRRADIANCE_TEXELS);
  let direction = texelDirection(local, IRRADIANCE_TEXELS);
  var sum = vec3f(0.0);
  var total = 0.0;
  for (var ray = 0; ray < RAYS_PER_PROBE; ray++) {
    let cosine = dot(direction, directions[ray]);
    if (cosine > 0.0 && hits[ray].a >= 0.0) {
      sum += hits[ray].rgb * cosine;
      total += cosine;
    }
  }
  var weight = steadyWeight;
  var previous = vec3f(0.0);
  // 显卡按 a + (b - a) * t 算 mix，t 为 1 时旧值仍会经舍入误差留下一丝，所以作废的内容根本不读
  if (weight < 1.0) {
    previous = textureLoad(probeIrradiance, probeTile(address.slot, IRRADIANCE_TEXELS) + 1 + local, address.cascade, 0).rgb;
    if (!isFiniteColor(previous)) {
      previous = vec3f(0.0);
      weight = 1.0;
    }
  }
  if (total <= 0.0) {
    return previous;
  }
  var fresh = sum / total;
  if (weight < 1.0) {
    let brightest = luminance(previous) * LARGEST_JUMP + SMALLEST_JUMP / frame.exposure;
    fresh *= min(1.0, brightest / max(luminance(fresh), 1e-6));
  }
  return min(mix(previous, fresh, weight), vec3f(BRIGHTEST_PROBE / frame.exposure));
}

fn blendVisibility(address: ProbeAddress, texel: i32, weight: f32) -> vec2f {
  let local = vec2i(texel % VISIBILITY_TEXELS, texel / VISIBILITY_TEXELS);
  let direction = texelDirection(local, VISIBILITY_TEXELS);
  // 只关心一格之内的遮挡，更远的都算这么远
  let limit = probeSpacing(address.cascade) * 2.0;
  var sum = vec2f(0.0);
  var total = 0.0;
  for (var ray = 0; ray < RAYS_PER_PROBE; ray++) {
    let share = pow(saturate(dot(direction, directions[ray])), VISIBILITY_SHARPNESS);
    let distance = min(abs(hits[ray].a), limit);
    sum += vec2f(distance, distance * distance) * share;
    total += share;
  }
  var previous = vec2f(limit, limit * limit);
  if (weight < 1.0) {
    let stored = textureLoad(probeVisibility, probeTile(address.slot, VISIBILITY_TEXELS) + 1 + local, address.cascade, 0).rg;
    previous = select(previous, stored, isFiniteNumber(stored.x) && isFiniteNumber(stored.y));
  }
  if (total <= 1e-4) {
    return previous;
  }
  // 这个方向附近没几条光线时少信一点，否则距离会跟着光线的朝向跳
  let trust = select(weight * saturate(total), 1.0, weight >= 1.0);
  return mix(previous, sum / total, trust);
}

// 离墙太近或陷在墙里的探针挪到空处，挪动不超过半格。位置定下来就不再动，画面才稳
fn updateState(offset: vec3f, age: f32, spacing: f32) -> vec4f {
  var nearestFront = 1e9;
  var nearestBack = 1e9;
  var frontDirection = vec3f(0.0);
  var backDirection = vec3f(0.0);
  var insideCount = 0;
  for (var ray = 0; ray < RAYS_PER_PROBE; ray++) {
    let distance = hits[ray].a;
    if (distance < 0.0) {
      insideCount++;
      if (-distance < nearestBack) {
        nearestBack = -distance;
        backDirection = directions[ray];
      }
    } else if (distance < nearestFront) {
      nearestFront = distance;
      frontDirection = directions[ray];
    }
  }
  let isInside = insideCount * 4 > RAYS_PER_PROBE;
  let clearance = spacing * 0.2;
  var moved = offset;
  if (age < PLACEMENT_UPDATES) {
    if (isInside) {
      moved += backDirection * (nearestBack + clearance);
    } else if (nearestFront < clearance) {
      moved -= frontDirection * (clearance - nearestFront);
    }
    moved = clamp(moved, vec3f(-0.45 * spacing), vec3f(0.45 * spacing));
  }
  return vec4f(moved, select(age, -age, isInside));
}
