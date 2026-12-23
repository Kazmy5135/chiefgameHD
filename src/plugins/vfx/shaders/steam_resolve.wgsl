// 把定点累加的浓度写成可以线性采样的贴图，顺手清零给下一帧用。
#include "plugins/vfx/shaders/lib/steam_cells.wgsl"

@group(1) @binding(0) var<storage, read_write> cells: array<atomic<u32>>;
@group(1) @binding(1) var output: texture_storage_3d<rg16float, write>;

@compute @workgroup_size(4, 4, 4)
fn resolveSteam(@builtin(global_invocation_id) cell: vec3u) {
  if (any(cell >= vec3u(steamGrid.size))) {
    return;
  }
  let address = cellAddress(cell);
  let sum = vec2f(f32(atomicExchange(&cells[address], 0u)), f32(atomicExchange(&cells[address + 1u], 0u)));
  textureStore(output, cell, vec4f(sum / FIXED_POINT, 0.0, 0.0));
}
