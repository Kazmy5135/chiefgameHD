// 水面波纹把光聚成的光纹，可平铺。平均值恒为 1：只是把光挪地方，不多也不少。
// r 是近处聚焦的，g 是远处聚焦的；越远的 mip 越糊，对应光源有大小、光纹散开。
#include "engine/shaders/frame.wgsl"

@group(1) @binding(184) var waterCaustics: texture_2d<f32>;

/** focus 是（近焦距离，远焦距离，图案边长），米。position 是光打在水面上的位置，travel 是从那里又走了多远。 */
fn causticAt(focus: vec3f, position: vec2f, travel: f32, level: f32) -> f32 {
  // 第 0 级能看出网格的棱角，从半级起。
  let blur = 0.6 + level + max(log2(max(travel / focus.y, 1.0)), 0.0) * 1.5;
  let pattern = textureSampleLevel(waterCaustics, linearRepeat, position / focus.z, blur).rg;
  let focused = mix(pattern.r, pattern.g, smoothstep(focus.x, focus.y, travel));
  // 贴着水面时光还没聚起来。
  return mix(1.0, focused, smoothstep(0.0, focus.x * 0.6, travel));
}
