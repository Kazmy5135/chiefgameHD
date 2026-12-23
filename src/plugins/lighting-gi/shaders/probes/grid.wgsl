// 探针网格的编号和位置。几层同样大小的格子套在相机周围，每外一层间距翻倍；
// 相机移动时格子按整格滚动，存储位置按格子坐标取模，所以旧探针原地不动。
// 与 probes/probeLayout.ts 一致。占用组 1 的 53 号绑定。
#include "engine/shaders/octahedral.wgsl"

const PROBE_CASCADES = 4;
const PROBE_COUNTS = vec3i(24, 12, 24);
const PROBES_PER_CASCADE = 6912;

// 每个探针在图集里的一格，不含一圈边框的边长
const IRRADIANCE_TEXELS = 6;
const VISIBILITY_TEXELS = 14;

struct ProbeGrid {
  // xyz 是最小角那个探针的格子坐标，w 是间距（米）
  cascades: array<vec4f, PROBE_CASCADES>,
}

@group(1) @binding(53) var<uniform> probeGrid: ProbeGrid;

struct ProbeAddress {
  cascade: u32,
  // 世界格子坐标，乘间距就是位置
  cell: vec3i,
  // 存储位置
  slot: vec3i,
}

fn probeSpacing(cascade: u32) -> f32 {
  return probeGrid.cascades[cascade].w;
}

fn wrapCell(cell: vec3i) -> vec3i {
  return ((cell % PROBE_COUNTS) + PROBE_COUNTS) % PROBE_COUNTS;
}

fn probeIndex(cascade: u32, slot: vec3i) -> u32 {
  let local = slot.x + PROBE_COUNTS.x * (slot.y + PROBE_COUNTS.y * slot.z);
  return cascade * u32(PROBES_PER_CASCADE) + u32(local);
}

fn probeAddress(index: u32) -> ProbeAddress {
  let cascade = index / u32(PROBES_PER_CASCADE);
  let local = i32(index % u32(PROBES_PER_CASCADE));
  let slot = vec3i(local % PROBE_COUNTS.x, (local / PROBE_COUNTS.x) % PROBE_COUNTS.y, local / (PROBE_COUNTS.x * PROBE_COUNTS.y));
  let base = vec3i(probeGrid.cascades[cascade].xyz);
  return ProbeAddress(cascade, base + wrapCell(slot - base), slot);
}

// 图集里这个探针那一格的左上角（含边框）
fn probeTile(slot: vec3i, texels: i32) -> vec2i {
  return vec2i(slot.x + slot.y * PROBE_COUNTS.x, slot.z) * (texels + 2);
}

// 朝 direction 取样时的像素坐标，双线性采样靠边框保证连续
fn probeTexel(slot: vec3i, direction: vec3f, texels: i32) -> vec2f {
  let local = (octahedralEncode(direction) * 0.5 + 0.5) * f32(texels) + 1.0;
  return vec2f(probeTile(slot, texels)) + local;
}
