// 二维波动方程，半隐式欧拉。九点拉普拉斯让波圈是圆的，不是菱形。
#include "plugins/water-rain/shaders/simulate/wake.wgsl"

@group(1) @binding(1) var previous: texture_2d<f32>;
/** 物体和水滴这一帧给水面的竖直速度，按窗口内的格子排。 */
@group(1) @binding(2) var force: texture_2d<f32>;
@group(1) @binding(3) var output: texture_storage_2d<rgba32float, write>;

fn load(cell: vec2i, size: i32) -> vec4f {
  let local = cell - wake.previousOrigin;
  // 刚移进窗口的格子里还是老地方的数据，当作静水。
  if (any(local < vec2i(0)) || any(local >= vec2i(size))) {
    return vec4f(0.0);
  }
  return textureLoad(previous, (cell % size + size) % size, 0);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = i32(textureDimensions(output).x);
  let local = vec2i(id.xy);
  let cell = wake.origin + local;
  let state = load(cell, size);
  let left = load(cell + vec2i(-1, 0), size).x;
  let right = load(cell + vec2i(1, 0), size).x;
  let near = load(cell + vec2i(0, -1), size).x;
  let far = load(cell + vec2i(0, 1), size).x;
  let corners = load(cell + vec2i(-1, -1), size).x + load(cell + vec2i(1, -1), size).x
    + load(cell + vec2i(-1, 1), size).x + load(cell + vec2i(1, 1), size).x;
  let laplacian = (4.0 * (left + right + near + far) + corners - 20.0 * state.x) / (6.0 * wake.cell * wake.cell);

  // 靠近窗口边沿加重阻尼，波走到头被吸收，不会弹回来。
  let border = f32(min(min(local.x, local.y), min(size - 1 - local.x, size - 1 - local.y))) / f32(size);
  let damping = wake.damping + 12.0 * (1.0 - smoothstep(0.0, 0.06, border));
  let decay = exp(-damping * wake.dt);
  var velocity = state.y + wake.speed * wake.speed * laplacian * wake.dt;
  velocity = (velocity + textureLoad(force, local, 0).x * wake.impulse) * decay;
  let height = (state.x + velocity * wake.dt) * decay;
  let slope = vec2f(right - left, far - near) / (2.0 * wake.cell);
  textureStore(output, (cell % size + size) % size, vec4f(height, velocity, slope));
}
