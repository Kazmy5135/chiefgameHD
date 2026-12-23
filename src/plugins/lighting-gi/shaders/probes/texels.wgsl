// blend 和 publish 之间传递的一个探针的内容：先亮度图（每格两个字），后距离图（每格一个字）。
#include "plugins/lighting-gi/shaders/probes/grid.wgsl"

const IRRADIANCE_COUNT = 36;
const VISIBILITY_COUNT = 196;
const PROBE_TEXEL_WORDS = 268;

fn texelDirection(texel: vec2i, texels: i32) -> vec3f {
  return octahedralDecode((vec2f(texel) + 0.5) / f32(texels) * 2.0 - 1.0);
}

// 边框上的格子对应里面哪一格：八面体展开图的边沿是对折着接上的
fn borderSource(texel: vec2i, texels: i32) -> vec2i {
  var source = texel;
  if (source.x < 0 || source.x >= texels) {
    source = vec2i(clamp(source.x, 0, texels - 1), texels - 1 - source.y);
  }
  if (source.y < 0 || source.y >= texels) {
    source = vec2i(texels - 1 - source.x, clamp(source.y, 0, texels - 1));
  }
  return source;
}
