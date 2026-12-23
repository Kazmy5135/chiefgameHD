// 随风摆。给材质的 displace 用，见 surface.wgsl 的 DisplaceInput。
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/math.wgsl"
#include "engine/shaders/surface.wgsl"

// 平时的风速，米/秒；reach 按这么大的风给
const USUAL_WIND = 1.4;
// 一阵风有多宽，米：挨着的东西先后弯下去，不是一起动
const GUST_WIDTH = 6.0;

// 顶点该挪多少米。bend 根部 0、尖上 1；phase 是 0–1 的随机数，每片叶子一个；
// reach 平时的风里尖上摆多远，米；period 摆一个来回几秒
fn windSway(input: DisplaceInput, bend: f32, phase: f32, reach: f32, period: f32) -> vec3f {
  let speed = length(frame.wind.xz);
  if (speed < 1e-3) {
    return vec3f(0.0);
  }
  let along = vec3f(frame.wind.x, 0.0, frame.wind.z) / speed;
  let across = vec3f(-along.z, 0.0, along.x);
  let angle = 2.0 * PI * (input.time / period + phase + input.seed - dot(input.origin, along) / GUST_WIDTH);
  // 顺着风弯过去一点，再在那附近来回晃
  let lean = 0.5 + 0.35 * sin(angle) + 0.15 * sin(angle * 2.3 + phase * 11.0);
  let sideways = 0.2 * sin(angle * 1.6 + phase * 7.0);
  // 越靠近尖弯得越快，才像一根草
  return (along * lean + across * sideways) * (bend * bend * reach * speed / USUAL_WIND);
}
