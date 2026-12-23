#include "engine/shaders/math.wgsl"

// alpha 是感知粗糙度的平方
fn distributionGgx(nDotH: f32, alpha: f32) -> f32 {
  let a2 = alpha * alpha;
  let d = (nDotH * a2 - nDotH) * nDotH + 1.0;
  return a2 / (PI * d * d);
}

// 已含分母 4·NL·NV
fn visibilitySmith(nDotV: f32, nDotL: f32, alpha: f32) -> f32 {
  let a2 = alpha * alpha;
  let v = nDotL * sqrt(nDotV * nDotV * (1.0 - a2) + a2);
  let l = nDotV * sqrt(nDotL * nDotL * (1.0 - a2) + a2);
  return 0.5 / max(v + l, 1e-5);
}

fn fresnelSchlick(f0: vec3f, vDotH: f32) -> vec3f {
  return f0 + (1.0 - f0) * pow5(1.0 - vDotH);
}

// 绒毛分布，用于布料
fn distributionCharlie(nDotH: f32, roughness: f32) -> f32 {
  let inverseAlpha = 1.0 / max(roughness * roughness, 0.01);
  let sinTheta = sqrt(max(1.0 - nDotH * nDotH, 0.0078125));
  return (2.0 + inverseAlpha) * pow(sinTheta, inverseAlpha) / (2.0 * PI);
}

// 环境反射对半球积分的近似（Karis），返回 f0 的系数和偏移
fn environmentBrdf(roughness: f32, nDotV: f32) -> vec2f {
  let r = roughness * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04);
  let a = min(r.x * r.x, exp2(-9.28 * nDotV)) * r.x + r.y;
  return vec2f(-1.04, 1.04) * a + r.zw;
}
