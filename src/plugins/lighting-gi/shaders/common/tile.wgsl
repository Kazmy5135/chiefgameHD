// check: DIVISOR=2
// 低分辨率的一格由全分辨率里的哪个像素代表。需要 define DIVISOR。
#include "engine/shaders/frame.wgsl"

// 固定取中间那个。结果按格积累时用它：代表的表面不会一帧换一块，边缘才不闪
fn tileCenter(tile: vec2u) -> vec2u {
  return min(tile * u32(DIVISOR) + u32(DIVISOR) / 2u, vec2u(frame.resolution) - 1u);
}

// 每帧换一个。结果在全分辨率上积累时用它：几帧下来每个像素都轮得到自己的光线
fn tileSample(tile: vec2u) -> vec2u {
  let sequence = fract(f32(frame.frameIndex % 1024u) * vec2f(0.7548776662, 0.5698402910) + 0.5);
  let offset = vec2u(sequence * f32(DIVISOR));
  return min(tile * u32(DIVISOR) + offset, vec2u(frame.resolution) - 1u);
}
