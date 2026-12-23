// 檐口零散滴下来的单颗水珠。成股的水由 streams.wgsl 画。
// check: SHADOW_SAMPLES=1
#include "plugins/water-rain/shaders/lib/billboard.wgsl"
#include "plugins/water-rain/shaders/lib/drips.wgsl"
#include "plugins/water-rain/shaders/lib/scatter_light.wgsl"

struct Strand {
  @builtin(position) position: vec4f,
  @location(0) corner: vec2f,
  @location(1) @interpolate(flat) light: vec3f,
  @location(2) @interpolate(flat) opacity: f32,
}

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Strand {
  let drop = dropAt(instance);
  // 几毫米的水滴贴到镜头前会放大成一团白，近处淡掉。
  let away = distance(drop.position, frame.cameraPosition);
  let near = smoothstep(0.8, 1.6, away);
  if (!drop.alive || drop.sinceLanding >= 0.0 || near <= 0.0) {
    return Strand(vec4f(0.0, 0.0, -1.0, 1.0), vec2f(0.0), vec3f(0.0), 0.0);
  }
  let halfLength = max(drop.speed * dripLook.shutter * 0.35, dripLook.width);
  let width = dripLook.width * 0.5;
  let drawn = max(width, pixelWidth(drop.position) * 0.6);
  let corner = quadCorner(vertex);
  let position = axialBillboard(drop.position, vec3f(0.0, 1.0, 0.0), drawn, halfLength, corner);
  let light = spriteLight(vertex, drop.position, normalize(drop.position - frame.cameraPosition), 0.6);
  // 远处细得只剩一丝，要亮一些才看得见；近处照样亮就成了白块。
  let brightness = mix(0.7, dripLook.brightness, smoothstep(3.0, 10.0, away));
  return Strand(frame.viewProjection * vec4f(position, 1.0), corner, softened(light * dripLook.color * brightness), near * threadFade(width, drawn));
}

@fragment
fn fragmentMain(strand: Strand) -> @location(0) vec4f {
  // 圆柱形的水：两侧边沿把光折过来最亮，中间透。
  let across = abs(strand.corner.x);
  let rim = smoothstep(0.35, 0.8, across) * smoothstep(1.0, 0.85, across);
  let ends = 1.0 - smoothstep(0.6, 1.0, abs(strand.corner.y));
  let body = smoothstep(1.0, 0.8, across) * ends * strand.opacity;
  return vec4f(strand.light * (0.35 + 1.1 * rim) * body, body * 0.2);
}
