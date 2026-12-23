// 给缩小了画的汽准备深度。小图一个像素对着大图几个像素，轮流取最近和最远的，
// 物体边上两边的深度就都留得下来，盖回去时才挑得到对的那边。
#include "engine/shaders/fullscreen.wgsl"
#include "engine/shaders/gbuffer.wgsl"
#include "plugins/vfx/shaders/lib/smoke_layer.wgsl"

@group(1) @binding(0) var<uniform> reduction: Reduction;

struct Reduction {
  // 每边缩小几倍
  scale: u32,
}

@fragment
fn smokeDepthFragment(input: FullscreenVertex) -> @location(0) vec4f {
  let pixel = vec2u(input.position.xy);
  let last = vec2u(frame.resolution) - 1u;
  let takesNearest = ((pixel.x + pixel.y) & 1u) == 0u;
  var chosen = select(0.0, FARTHEST, takesNearest);
  for (var i = 0u; i < reduction.scale * reduction.scale; i++) {
    let offset = vec2u(i % reduction.scale, i / reduction.scale);
    let raw = textureLoad(gDepth, min(pixel * reduction.scale + offset, last), 0);
    let depth = min(viewDepthFromDepth(raw), FARTHEST);
    chosen = select(max(chosen, depth), min(chosen, depth), takesNearest);
  }
  return vec4f(chosen, 0.0, 0.0, 0.0);
}
