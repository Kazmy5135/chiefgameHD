#include "engine/shaders/frame.wgsl"

const SHADING_STANDARD = 0u;
const SHADING_SUBSURFACE = 1u;
const SHADING_CLOTH = 2u;

// 材质能读到的几何信息
struct SurfaceInput {
  worldPosition: vec3f,
  // 物体空间，已含缩放前的原始坐标；程序化图案用它，物体移动时花纹不会游
  localPosition: vec3f,
  localNormal: vec3f,
  // 世界空间，已按正反面翻好
  normal: vec3f,
  tangent: vec4f,
  uv: vec2f,
  color: vec4f,
  // 从表面指向相机
  viewDirection: vec3f,
  // 一个像素在表面上盖住多少米，用来淡出高频图案
  footprint: f32,
  // 每个实例一个 0–1 随机数
  seed: f32,
}

struct Surface {
  albedo: vec3f,
  roughness: f32,
  // 世界空间
  normal: vec3f,
  metallic: f32,
  // 尼特
  emissive: vec3f,
  occlusion: f32,
  shadingModel: u32,
  // 含义随 shadingModel 变，见 docs/ARCHITECTURE.md 第 6 节
  param: f32,
  opacity: f32,
}

fn defaultSurface(input: SurfaceInput) -> Surface {
  return Surface(vec3f(0.5), 0.6, input.normal, 0.0, vec3f(0.0), 1.0, SHADING_STANDARD, 0.0, 1.0);
}

// 切线空间法线贴图，strength 1 为原样
fn applyNormalMap(input: SurfaceInput, sampled: vec3f, strength: f32) -> vec3f {
  let local = vec3f((sampled.xy * 2.0 - 1.0) * strength, sampled.z * 2.0 - 1.0);
  let tangent = normalize(input.tangent.xyz);
  let bitangent = cross(input.normal, tangent) * input.tangent.w;
  return normalize(tangent * local.x + bitangent * local.y + input.normal * local.z);
}

// 图案细到小于一个像素时淡出到 0；frequency 是每米多少个周期
fn detailVisibility(input: SurfaceInput, frequency: f32) -> f32 {
  return 1.0 - smoothstep(0.25, 0.7, input.footprint * frequency);
}

// 由高度（米）的屏幕空间变化推出法线，给程序化凹凸用
fn applyHeight(input: SurfaceInput, height: f32) -> vec3f {
  let dx = dpdx(input.worldPosition);
  let dy = dpdy(input.worldPosition);
  let r1 = cross(dy, input.normal);
  let r2 = cross(input.normal, dx);
  let determinant = dot(dx, r1);
  let gradient = sign(determinant) * (dpdx(height) * r1 + dpdy(height) * r2);
  return normalize(abs(determinant) * input.normal - gradient);
}
