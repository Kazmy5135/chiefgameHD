// 檐口水帘：水多时从檐边一股股淌下来，几条细流绞在一起，越往下越快越细，最后断成水珠。
// 花纹跟着水走：时刻 m 离开檐口的水，落了 t 秒后在 g·t²/2 处，所以按 m = 现在 - t 取花纹，
// 自然就有上密下疏的加速感。水一少，断口从下往上爬，先成珠串，再剩单颗的滴水。
// check: SHADOW_SAMPLES=1
#include "plugins/water-rain/shaders/lib/billboard.wgsl"
#include "plugins/water-rain/shaders/lib/drips.wgsl"
#include "plugins/water-rain/shaders/lib/scatter_light.wgsl"

const FILAMENTS = 3u;

struct Stream {
  @builtin(position) position: vec4f,
  /** x 横向，米；y 离檐口多远，米。 */
  @location(0) place: vec2f,
  @location(1) light: vec3f,
  @location(2) @interpolate(flat) flow: f32,
  @location(3) @interpolate(flat) seed: u32,
  @location(4) @interpolate(flat) pixel: f32,
}

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Stream {
  let site = dripSites[instance];
  let flow = streamFlow(site);
  if (flow < 0.12) {
    return Stream(vec4f(0.0, 0.0, -1.0, 1.0), vec2f(0.0), vec3f(0.0), 0.0, 0u, 0.0);
  }
  let corner = quadCorner(vertex);
  let length = site.edge.y - site.ground;
  let middle = vec3f(site.edge.x, (site.edge.y + site.ground) * 0.5, site.edge.z) + vec3f(site.outward.x, 0.0, site.outward.y) * 0.03;
  let halfWidth = dripLook.streamWidth;
  let position = axialBillboard(middle, vec3f(0.0, 1.0, 0.0), halfWidth, length * 0.5, corner);
  let light = scatteredLight(position, normalize(position - frame.cameraPosition));
  let place = vec2f(corner.x * halfWidth, site.edge.y - position.y);
  return Stream(frame.viewProjection * vec4f(position, 1.0), place, light * dripLook.brightness, flow, site.seed, pixelWidth(middle));
}

/** 一维的平滑噪声，0–1。 */
fn wander(position: f32, seed: u32) -> f32 {
  let cell = floor(position);
  let t = fract(position);
  let near = random2(bitcast<u32>(i32(cell)), seed).x;
  let far = random2(bitcast<u32>(i32(cell) + 1), seed).x;
  return mix(near, far, t * t * (3.0 - 2.0 * t));
}

@fragment
fn fragmentMain(stream: Stream) -> @location(0) vec4f {
  let fallen = max(stream.place.y, 0.0);
  let t = sqrt(2.0 * fallen / GRAVITY);
  let left = frame.time - t;
  var body = 0.0;
  var rim = 0.0;
  for (var i = 0u; i < FILAMENTS; i++) {
    let seed = stream.seed + i * 131u;
    // 刚离开檐口时贴在一起，越落散得越开。
    let sway = (wander(left * 5.0, seed) - 0.5) + 0.35 * (wander(left * 17.0, seed + 1u) - 0.5);
    let center = sway * dripLook.streamWidth * (0.35 + 1.1 * t);
    // 同样多的水，越快越细。
    let pulse = wander(left * 11.0, seed + 2u);
    let thickness = dripLook.width * (0.5 + 1.1 * pulse) * stream.flow / sqrt(1.0 + 3.0 * t);
    let drawn = max(thickness, stream.pixel * 0.6);
    let across = abs(stream.place.x - center) / drawn;
    // 断口：越往下、水越少，断得越多。
    let whole = wander(left * 26.0, seed + 3u) + 0.35 * pulse;
    let broken = 0.95 * t + 0.75 * (1.0 - stream.flow) - 0.25;
    let joined = smoothstep(broken - 0.12, broken + 0.12, whole);
    let coverage = smoothstep(1.0, 0.55, across) * joined * thickness / drawn;
    body = max(body, coverage);
    rim = max(rim, coverage * smoothstep(0.25, 0.75, across) + coverage * smoothstep(0.75, 1.0, pulse) * 0.6);
  }
  let ends = smoothstep(0.0, 0.03, fallen);
  return vec4f(stream.light * (0.45 + 1.3 * rim) * body * ends, body * 0.4 * ends);
}
