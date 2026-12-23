// 先把天空铺进倒影图，后面每个像素查好几次倒影时就不用反复算云。
#include "engine/shaders/fullscreen.wgsl"
#include "engine/shaders/sky.wgsl"

@fragment
fn fragmentMain(in: FullscreenVertex) -> @location(0) vec4f {
  // 近平面就是水面，反推出来的点落在水面上；地平线以下的那半边用不到。
  let direction = cameraRay(in.uv);
  return vec4f(skyRadiance(direction * sign(direction.y)) * frame.exposure, 1.0);
}
