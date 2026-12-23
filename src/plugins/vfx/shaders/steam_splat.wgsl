// 把汽粒子的浓度撒进粗网格。累加用定点整数，先后次序不影响结果。
#include "engine/shaders/color.wgsl"
#include "plugins/vfx/shaders/lib/particle.wgsl"
#include "plugins/vfx/shaders/lib/emitter.wgsl"
#include "plugins/vfx/shaders/lib/steam_cells.wgsl"

const SPLATS = 4u;

@group(1) @binding(0) var<storage, read> blocks: array<Block>;
@group(1) @binding(1) var<storage, read> particles: array<Particle>;
@group(1) @binding(2) var<storage, read_write> cells: array<atomic<u32>>;

@compute @workgroup_size(64)
fn splatSteam(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) index: u32) {
  let particle = particles[blocks[group.x].firstSlot + index];
  if (!isAlive(particle) || layers[particle.layer].kind != KIND_SMOKE) {
    return;
  }
  let curves = sampleCurves(particle.layer, lifeFraction(particle));
  let radius = 0.5 * particleSize(particle, curves);
  // 整团的消光截面（平均厚度约为正中的一半），摊到一个格子的体积里
  let crossSection = 0.5 * layers[particle.layer].strength * curves.y * PI * radius * radius;
  let extinction = crossSection / (f32(SPLATS) * steamGrid.cellSize * steamGrid.cellSize * steamGrid.cellSize);
  let albedo = saturate(luminance(layers[particle.layer].color));
  for (var i = 0u; i < SPLATS; i++) {
    let offset = (randomFor(particle.seed, 32u + i) * 2.0 - 1.0) * radius * 0.6;
    deposit((particle.position + offset - steamGrid.origin) / steamGrid.cellSize - 0.5, vec2f(1.0, albedo) * extinction);
  }
}

// 按三线性权重分给周围八格，粒子慢慢移动时浓度不会跳
fn deposit(position: vec3f, amount: vec2f) {
  let cell = floor(position);
  let f = position - cell;
  for (var i = 0u; i < 8u; i++) {
    let corner = vec3f(f32(i & 1u), f32((i >> 1u) & 1u), f32(i >> 2u));
    let neighbor = cell + corner;
    if (any(neighbor < vec3f(0.0)) || any(neighbor >= steamGrid.size)) {
      continue;
    }
    let weight = mix(1.0 - f, f, corner);
    let share = vec2u(amount * weight.x * weight.y * weight.z * FIXED_POINT);
    let address = cellAddress(vec3u(neighbor));
    atomicAdd(&cells[address], share.x);
    atomicAdd(&cells[address + 1u], share.y);
  }
}
