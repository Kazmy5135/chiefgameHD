// 挡住坏值。间接光会反复弹，历史会一帧传一帧，放进去一个非数或无穷大，几秒就把整屏染白。
#include "engine/shaders/finite.wgsl"

// 尼特。场景里最亮的火苗也到不了；存探针的半精度最大 65504，留足余量
const BRIGHTEST_RADIANCE = 3e4;

// 坏的换成 fallback，正常的压到 brightest 以内
fn guardColor(color: vec3f, fallback: vec3f, brightest: f32) -> vec3f {
  if (!isFiniteColor(color)) {
    return fallback;
  }
  return clamp(color, vec3f(0.0), vec3f(brightest));
}
