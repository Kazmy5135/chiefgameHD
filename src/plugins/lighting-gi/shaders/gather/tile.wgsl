// 低分辨率的一格由全分辨率里的哪个像素代表。每帧换一个，累积起来就覆盖了整格。
// 需要 define DIVISOR。
#include "engine/shaders/frame.wgsl"

fn representative(tile: vec2u) -> vec2u {
  let sequence = fract(f32(frame.frameIndex % 1024u) * vec2f(0.7548776662, 0.5698402910) + 0.5);
  let offset = vec2u(sequence * f32(DIVISOR));
  return min(tile * u32(DIVISOR) + offset, vec2u(frame.resolution) - 1u);
}
