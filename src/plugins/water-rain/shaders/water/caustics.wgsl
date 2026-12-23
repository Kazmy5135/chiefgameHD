// 画光纹：把一张网格按波纹的坡度错开，挤在一起的地方就亮。
// 每个像素的亮度 = 原来的面积 / 错开后的面积，折叠处几层相加，所以能出真正的亮线。
#include "engine/shaders/frame.wgsl"
#include "plugins/water-rain/shaders/lib/patches.wgsl"

struct CausticMesh {
  /** 两档聚焦距离，米。 */
  focus: vec2f,
  tile: f32,
  grid: u32,
  /** 一块起伏图案里横着放得下几块雨圈图案。 */
  ringRepeat: f32,
  /** 光纹图的边长，纹素。 */
  size: f32,
}
@group(1) @binding(0) var<uniform> mesh: CausticMesh;

struct CausticVertex {
  @builtin(position) position: vec4f,
  @location(0) source: vec2f,
  @location(1) @interpolate(flat) channel: vec2f,
}

/** 网格比图案四周多出这么一圈，错开后跨过边界的部分才接得上。 */
const MARGIN = 0.12;

/** 实例 0 画近焦，1 画远焦。 */
@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> CausticVertex {
  let quad = vertex / 6u;
  let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
  let cell = vec2f(vec2u(quad % mesh.grid, quad / mesh.grid) + corners[vertex % 6u]) / f32(mesh.grid);
  let source = cell * (1.0 + 2.0 * MARGIN) - MARGIN;
  let level = max(log2(f32(textureDimensions(waterPatches).x) / f32(mesh.grid)), 0.0);
  let swell = textureSampleLevel(waterPatches, linearRepeat, source, LAYER_SWELL, level).yz;
  let rings = textureSampleLevel(
    waterPatches, linearRepeat, source * mesh.ringRepeat, LAYER_RINGS, level + log2(mesh.ringRepeat)).yz;
  let isFar = instance == 1u;
  // 反射光偏转的角度是坡度的两倍。
  let shift = (swell + rings) * 2.0 * select(mesh.focus.x, mesh.focus.y, isFar) / mesh.tile;
  let place = source + shift;
  let clip = vec2f(place.x * 2.0 - 1.0, 1.0 - place.y * 2.0);
  return CausticVertex(vec4f(clip, 0.0, 1.0), source * mesh.size, select(vec2f(1.0, 0.0), vec2f(0.0, 1.0), isFar));
}

@fragment
fn fragmentMain(fragment: CausticVertex) -> @location(0) vec4f {
  let dx = dpdx(fragment.source);
  let dy = dpdy(fragment.source);
  // 焦线上面积趋于零，限住最亮处，免得闪出单个白点。
  let concentration = min(abs(dx.x * dy.y - dx.y * dy.x), 24.0);
  return vec4f(fragment.channel * concentration, 0.0, 0.0);
}
