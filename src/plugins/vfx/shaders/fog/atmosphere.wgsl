// 空气的质感，不随时刻变的部分。
// 字段含义见 fog/atmosphere.ts
struct Atmosphere {
  tint: vec3f,
  clearDistance: vec2f,
  patchScale: f32,
  patchAmount: f32,
  mistDensity: f32,
  mistHeight: f32,
  mistScale: f32,
  mistRise: f32,
  mistClumpScale: f32,
  mistCover: f32,
  steamCoupling: f32,
  anisotropy: f32,
  sunScattering: f32,
  shaftSpread: f32,
  lampScattering: f32,
  skyScattering: f32,
  skyFog: f32,
}

@group(1) @binding(65) var<uniform> atmosphere: Atmosphere;
