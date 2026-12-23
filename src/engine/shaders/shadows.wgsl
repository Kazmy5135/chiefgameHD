// 主光级联和局部灯阴影。占用组 1 的 112–115 号绑定。返回 0 全暗，1 全亮。
// 需要 define SHADOW_SAMPLES。
// check: SHADOW_SAMPLES=4
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/sampling.wgsl"
#include "engine/shaders/lights.wgsl"

const SUN_CASCADES = 4;
// 主光半影在地面上的半径，米。阴天的光本来就软
const SUN_PENUMBRA = 0.06;

struct SunShadow {
  matrices: array<mat4x4f, SUN_CASCADES>,
  // 每级覆盖到的观察深度，米
  splits: vec4f,
  // 每级一个纹素有多大，米
  texelSizes: vec4f,
}

struct LocalShadow {
  matrix: mat4x4f,
}

@group(1) @binding(112) var sunShadowMap: texture_depth_2d_array;
@group(1) @binding(113) var<uniform> sunShadow: SunShadow;
@group(1) @binding(114) var localShadowMap: texture_depth_2d_array;
@group(1) @binding(115) var<storage, read> localShadows: array<LocalShadow>;

// 这个观察深度落在第几级；等于 SUN_CASCADES 时太远，没有阴影
fn sunCascadeAt(viewDepth: f32) -> u32 {
  let beyond = vec4f(viewDepth) > sunShadow.splits;
  return u32(beyond.x) + u32(beyond.y) + u32(beyond.z) + u32(beyond.w);
}

// noise 是 0–1 的随机数，用来旋转采样圆盘
fn sunVisibility(position: vec3f, normal: vec3f, viewDepth: f32, noise: f32) -> f32 {
  // 级联交界处用噪声错开，看不出接缝
  let cascade = sunCascadeAt(viewDepth * (1.0 + 0.08 * noise));
  if (cascade >= u32(SUN_CASCADES)) {
    return 1.0;
  }
  let texel = sunShadow.texelSizes[cascade];
  let origin = position + normal * texel * 1.5;
  let radius = max(SUN_PENUMBRA, texel);
  let basis = orthonormalBasis(frame.sunDirection);
  var lit = 0.0;
  for (var i = 0u; i < SHADOW_SAMPLES; i++) {
    let disk = vogelDisk(i, SHADOW_SAMPLES, noise * 2.0 * PI) * radius;
    let clip = sunShadow.matrices[cascade] * vec4f(origin + alongReceiver(disk, basis, normal), 1.0);
    lit += textureSampleCompareLevel(sunShadowMap, shadowSampler, uvFromClip(clip.xy), cascade, clip.z);
  }
  return lit / f32(SHADOW_SAMPLES);
}

fn localVisibility(light: Light, position: vec3f, normal: vec3f, noise: f32) -> f32 {
  if (light.shadowLayer < 0) {
    return 1.0;
  }
  let toLight = light.position - position;
  let layer = u32(light.shadowLayer) + select(0u, cubeFace(-toLight), light.kind == LIGHT_POINT);
  let distance = length(toLight);
  // 一个纹素在这个距离上有多大；90 度视角下是 2·距离/分辨率
  let texel = 2.0 * distance / f32(textureDimensions(localShadowMap).x);
  let origin = position + normal * texel * 1.5;
  // 按遮挡物在半路上估半影，宽度就等于发光体大小
  let radius = max(light.radius, texel * 1.5);
  let basis = orthonormalBasis(toLight / distance);
  var lit = 0.0;
  for (var i = 0u; i < SHADOW_SAMPLES; i++) {
    let disk = vogelDisk(i, SHADOW_SAMPLES, noise * 2.0 * PI) * radius;
    let clip = localShadows[layer].matrix * vec4f(origin + alongReceiver(disk, basis, normal), 1.0);
    let uv = uvFromClip(clip.xy / clip.w);
    lit += textureSampleCompareLevel(localShadowMap, shadowSampler, uv, layer, clip.z / clip.w);
  }
  return lit / f32(SHADOW_SAMPLES);
}

// 把垂直于光线的圆盘偏移顺着光线推到受光面上。采样点都落在同一平面，斜面就不会挡住自己。
// basis 的 z 轴指向光源。
fn alongReceiver(disk: vec2f, basis: mat3x3f, normal: vec3f) -> vec3f {
  let offset = basis[0] * disk.x + basis[1] * disk.y;
  let slope = -dot(offset, normal) / max(dot(basis[2], normal), 0.1);
  return offset + basis[2] * slope;
}

// 与 render/localShadowViews.ts 里六个面的顺序一致：+X -X +Y -Y +Z -Z
fn cubeFace(direction: vec3f) -> u32 {
  let size = abs(direction);
  if (size.x >= size.y && size.x >= size.z) {
    return select(1u, 0u, direction.x >= 0.0);
  }
  if (size.y >= size.z) {
    return select(3u, 2u, direction.y >= 0.0);
  }
  return select(5u, 4u, direction.z >= 0.0);
}
