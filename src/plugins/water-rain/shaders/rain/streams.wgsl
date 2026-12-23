// 檐口水帘：水多时从少数几个落水点掉下来，几条细流绞在一起，每条在不同的高度断成水珠。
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
  if (flow < 0.06) {
    return Stream(vec4f(0.0, 0.0, -1.0, 1.0), vec2f(0.0), vec3f(0.0), 0.0, 0u, 0.0);
  }
  let corner = quadCorner(vertex);
  let ground = landingHeight(site);
  let length = site.edge.y - ground;
  let middle = vec3f(site.edge.x, (site.edge.y + ground) * 0.5, site.edge.z) + vec3f(site.outward.x, 0.0, site.outward.y) * 0.03;
  let halfWidth = dripLook.streamWidth;
  let position = axialBillboard(middle, vec3f(0.0, 1.0, 0.0), halfWidth, length * 0.5, corner);
  // 水折进来的是四周一大片的光，不只是贴着檐底那点暗处的，整股按中段算。
  let light = scatteredLight(middle, normalize(middle - frame.cameraPosition), 0.3);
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

/** 一条细流断开以后的水珠：一段段排着队往下掉，越往下越稀、越散。返回覆盖。 */
fn beadCoverage(place: f32, center: f32, left: f32, sinceBreak: f32, width: f32, pixel: f32, seed: u32) -> f32 {
  let queue = left * 30.0;
  let cell = i32(floor(queue));
  let chance = random4(bitcast<u32>(cell), seed + 7u);
  if (chance.x > max(0.95 - 0.6 * sinceBreak, 0.4)) {
    return 0.0;
  }
  let along = (fract(queue) - 0.3 - 0.4 * chance.y) / (0.12 + 0.18 * chance.z);
  let size = width * (0.7 + 1.1 * chance.w);
  let drawn = max(size, pixel * 0.6);
  let across = (place - center - (chance.z - 0.5) * 0.16 * sinceBreak) / drawn;
  return smoothstep(1.0, 0.4, length(vec2f(across, along))) * size / drawn;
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
    let chance = random4(seed, 3u);
    // 刚离开檐口时贴在一起，边落边互相绞着散开。
    let sway = (wander(left * 5.0, seed) - 0.5) + 0.7 * (wander(left * 15.0, seed + 1u) - 0.5);
    let center = (sway * (0.8 + 1.2 * t) + (chance.w - 0.5) * 0.4) * dripLook.streamWidth;
    // 同样多的水，越快越细。
    let pulse = wander(left * 11.0, seed + 2u);
    let thickness = dripLook.width * (0.4 + 1.4 * chance.x * chance.x) * (0.5 + pulse) * sqrt(stream.flow) / sqrt(1.0 + 1.5 * t);
    let drawn = max(thickness, stream.pixel * 0.6);
    let across = abs(stream.place.x - center) / drawn;
    // 每条在自己的高度断开；水越少断得越早。
    let sinceBreak = t - (0.2 + 0.6 * chance.y) * smoothstep(0.0, 0.5, stream.flow) - 0.12 * (pulse - 0.5);
    let joined = 1.0 - smoothstep(-0.05, 0.05, sinceBreak);
    let strand = smoothstep(1.0, 0.55, across) * joined * thickness / drawn;
    let beads = beadCoverage(stream.place.x, center, left, max(sinceBreak, 0.0), thickness * 1.3, stream.pixel, seed) * (1.0 - joined);
    body = max(body, max(strand, beads));
    // 水是透的，亮的是折着天光的边、鼓起来的地方和水珠。
    rim = max(rim, strand * (smoothstep(0.3, 0.8, across) * 0.6 + smoothstep(0.6, 1.0, pulse)) + beads);
  }
  let ends = smoothstep(0.0, 0.03, fallen);
  return vec4f(stream.light * (0.45 + 1.6 * rim) * body * ends, body * 0.25 * ends);
}
