// 降噪用的几何信息：法线、观察深度、已经积累了多少帧。深度 0 表示这里是天空。
#include "engine/shaders/octahedral.wgsl"

struct Guide {
  normal: vec3f,
  viewDepth: f32,
  historyLength: f32,
}

fn packGuide(guide: Guide) -> vec4f {
  return vec4f(octahedralEncode(guide.normal), guide.viewDepth, guide.historyLength);
}

fn unpackGuide(texel: vec4f) -> Guide {
  return Guide(octahedralDecode(texel.xy), texel.z, texel.w);
}

// 两点是不是同一块表面。slope 是视线和表面的夹角余弦，越斜允许的深度差越大
fn isSameSurface(a: Guide, b: Guide, slope: f32) -> bool {
  let tolerance = 0.02 + 0.05 * (1.0 - slope);
  return b.viewDepth > 0.0 && abs(a.viewDepth - b.viewDepth) < tolerance * a.viewDepth && dot(a.normal, b.normal) > 0.85;
}
