// 读 GBuffer。占用组 1 的 100–105 号绑定。
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/octahedral.wgsl"
#include "engine/shaders/shading_point.wgsl"

@group(1) @binding(100) var gAlbedo: texture_2d<f32>;
@group(1) @binding(101) var gNormal: texture_2d<f32>;
@group(1) @binding(102) var gMaterial: texture_2d<f32>;
@group(1) @binding(103) var gEmissive: texture_2d<f32>;
@group(1) @binding(104) var gDepth: texture_depth_2d;

fn pixelUv(pixel: vec2u) -> vec2f {
  return (vec2f(pixel) + 0.5) * frame.inverseResolution;
}

// 只在 gDepth 大于 0 的像素上有意义
fn loadShadingPoint(pixel: vec2u) -> ShadingPoint {
  let uv = pixelUv(pixel);
  let depth = textureLoad(gDepth, pixel, 0);
  let albedo = textureLoad(gAlbedo, pixel, 0);
  let material = textureLoad(gMaterial, pixel, 0);

  var point: ShadingPoint;
  point.pixel = vec2f(pixel) + 0.5;
  point.uv = uv;
  point.viewDepth = viewDepthFromDepth(depth);
  point.position = worldFromDepth(uv, depth);
  point.view = normalize(frame.cameraPosition - point.position);
  point.normal = octahedralDecode(textureLoad(gNormal, pixel, 0).xy);
  point.albedo = albedo.rgb;
  point.occlusion = albedo.a;
  point.roughness = material.r;
  point.metallic = material.g;
  point.param = material.b;
  point.shadingModel = u32(material.a * 255.0 + 0.5);
  return point;
}
