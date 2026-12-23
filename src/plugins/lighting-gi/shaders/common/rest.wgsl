// 已经积累稳的格子隔几帧才追一次光线，相邻的错开。各个 pass 各算一遍，必须得到同样的结果。
#include "engine/shaders/frame.wgsl"

// schedule.x：积累了这么多帧才可以歇；schedule.y：每几帧追一次，1 从不歇，2 或 4
fn isResting(tile: vec2u, historyLength: f32, schedule: vec2f) -> bool {
  let period = u32(schedule.y);
  // 每 4 帧一次时，2×2 的四格轮流追
  let turn = (tile.x + tile.y * (period / 2u) + frame.frameIndex) % period;
  return historyLength >= schedule.x && turn != 0u;
}
