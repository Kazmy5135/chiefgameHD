// 起伏贴图：RG 坡度，B 高度，A 坡度平方的一半。由 tools/materials/packing.ts 打包。
#include "plugins/materials/shaders/lib/patterns.wgsl"

struct Relief {
  slope: vec2f,
  height: f32,
  // 缩小以后被平均掉的坡度。不加回粗糙度，远处的高光就会闪。
  variance: f32,
}

fn sampleRelief(map: texture_2d<f32>, site: Site, tile: f32) -> Relief {
  return decodeRelief(sampleAlongUv(map, site, tile));
}

fn decodeRelief(texel: vec4f) -> Relief {
  // 贴图的纹理顺着自己的 V 画，网格的长边是 U，见 sampleAlongUv。
  let slope = (texel.gr * 255.0 - 128.0) / 127.0;
  let meanSquare = texel.a * 2.0;
  return Relief(slope, texel.b, max(0.0, meanSquare - dot(slope, slope)));
}

// 坡度是高度沿 U、V 的增长率：坡往哪边高，法线就往反方向倒。
fn tiltNormal(input: SurfaceInput, slope: vec2f) -> vec3f {
  let tangent = normalize(input.tangent.xyz);
  let bitangent = cross(input.normal, tangent) * input.tangent.w;
  return normalize(input.normal - tangent * slope.x - bitangent * slope.y);
}

fn roughnessWithVariance(roughness: f32, variance: f32) -> f32 {
  let alpha = roughness * roughness;
  let widened = sqrt(alpha * alpha + min(variance, 0.5));
  return clamp(sqrt(widened), 0.04, 1.0);
}
