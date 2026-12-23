// 光纹反光按 BOUNCE_STEP 的倍数降分辨率算，每帧换格里的一个像素，时域滤波把它补全。
// 存的是除掉底色的亮度，放大时再乘回每个像素自己的底色，铜锈和木纹就不会糊。
// check: BOUNCE_STEP=2
#include "engine/shaders/frame.wgsl"

/** 降分辨率图上的第 cell 格，这一帧代表哪个像素。 */
fn bouncePixel(cell: vec2u) -> vec2u {
  let turn = frame.frameIndex % 4u;
  let offset = vec2u(((turn + 1u) >> 1u) & 1u, turn & 1u) * u32(BOUNCE_STEP - 1);
  return min(cell * u32(BOUNCE_STEP) + offset, vec2u(frame.resolution) - 1u);
}

/** 用来除和乘的底色。加一点，黑的地方才不会除爆。 */
fn bounceTint(albedo: vec3f) -> vec3f {
  return albedo + 0.04;
}
