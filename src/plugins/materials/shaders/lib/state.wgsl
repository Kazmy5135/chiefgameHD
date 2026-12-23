// 实体当下的状态：游戏往 InstanceParams 组件里填，全是 0 就是材质配置原样。
// 一只怪物身上所有材质共用这四个数，所以每一位在哪种材质上都是同一个意思，见 content/materials/README.md。
#include "engine/shaders/surface.wgsl"

// x：过热，0 冷 – 1 烧透，加在配置的 heatAmount 上。
fn heatState(input: SurfaceInput, configured: f32) -> f32 {
  return saturate(configured + input.instanceParams.x);
}

// y：瞳孔，-1 缩成一线 – 0 配置原样 – 1 全放开。
fn pupilState(input: SurfaceInput, configured: f32) -> f32 {
  let open = clamp(input.instanceParams.y, -1.0, 1.0);
  return select(configured * (1.0 + 0.8 * open), mix(configured, 0.8, open), open > 0.0);
}

// z：身上的光，-1 熄灭 – 0 配置原样 – 1 亮一倍，可以更大。
fn glowState(input: SurfaceInput) -> f32 {
  return max(0.0, 1.0 + input.instanceParams.z);
}
