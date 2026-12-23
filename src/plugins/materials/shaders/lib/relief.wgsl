// 起伏贴图：RG 坡度，B 高度，A 坡度平方的一半。由 tools/materials/packing.ts 打包。
#include "plugins/materials/shaders/lib/patterns.wgsl"

struct Relief {
  // 世界空间，见 site.wgsl 的 bendFromUv。
  bend: vec3f,
  height: f32,
  // 缩小以后被平均掉的坡度。不加回粗糙度，远处的高光就会闪。
  variance: f32,
}

fn sampleRelief(map: texture_2d<f32>, site: Site, tile: f32) -> Relief {
  let texel = sampleAlongUv(map, site, tile);
  let slope = (texel.rg * 255.0 - 128.0) / 127.0;
  let lost = max(0.0, texel.a * 2.0 - dot(slope, slope));
  // 贴图的纹理顺着自己的 V 画，网格的长边是 U，见 sampleAlongUv。
  return Relief(bendFromUv(site, slope.yx), texel.b, lost);
}

fn roughnessWithVariance(roughness: f32, variance: f32) -> f32 {
  let alpha = roughness * roughness;
  let widened = sqrt(alpha * alpha + min(variance, 0.5));
  return clamp(sqrt(widened), 0.04, 1.0);
}
