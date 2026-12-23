// 檐口水帘：水多时从少数几个落水点掉下来，几条细流越落越细，在不同的高度断成一截截短丝和水珠。
// 水是透的：中间看得见背后被折弯的景，只有边沿映着天光、朝灯那侧有一线高光。
// 花纹跟着水走：时刻 m 离开檐口的水，落了 t 秒后在 g·t²/2 处，所以按 m = 现在 - t 取花纹，
// 自然就有上密下疏的加速感。水一少，断口从下往上爬，先成珠串，再剩单颗的滴水。
// check: SHADOW_SAMPLES=1
#include "plugins/water-rain/shaders/lib/billboard.wgsl"
#include "plugins/water-rain/shaders/lib/drips.wgsl"
#include "plugins/water-rain/shaders/lib/scatter_light.wgsl"

/** 水帘还没画上去的画面，透过水看到的就是它。 */
@group(1) @binding(22) var background: texture_2d<f32>;

const FILAMENTS = 3u;
/** 圆水柱像一面放大镜，背后的景最多偏开它半宽的几倍；再宽也不超过这么多像素。 */
const BEND = 3.0;
const MAX_BEND_PIXELS = 36.0;

struct Stream {
  @builtin(position) position: vec4f,
  /** x 横向，米；y 离檐口多远，米。 */
  @location(0) place: vec2f,
  @location(1) @interpolate(flat) ambient: vec3f,
  @location(2) @interpolate(flat) lamp: vec3f,
  /** 灯偏在哪一侧，水量，一个像素多宽（米），近处淡掉以后剩几成。 */
  @location(3) @interpolate(flat) shape: vec4f,
  @location(4) @interpolate(flat) seed: u32,
}

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Stream {
  let hidden = Stream(vec4f(0.0, 0.0, -1.0, 1.0), vec2f(0.0), vec3f(0.0), vec3f(0.0), vec4f(0.0), 0u);
  let site = dripSites[instance];
  let flow = streamFlow(site);
  if (flow < 0.06) {
    return hidden;
  }
  let ground = landingHeight(site);
  let length = site.edge.y - ground;
  let middle = vec3f(site.edge.x, (site.edge.y + ground) * 0.5, site.edge.z) + vec3f(site.outward.x, 0.0, site.outward.y) * 0.03;
  // 水帘是竖着的，离得多近只看水平方向。
  let near = smoothstep(1.2, 2.2, distance(middle.xz, frame.cameraPosition.xz));
  if (near <= 0.0) {
    return hidden;
  }
  let corner = quadCorner(vertex);
  let halfWidth = dripLook.streamWidth * 2.0;
  let position = axialBillboard(middle, vec3f(0.0, 1.0, 0.0), halfWidth, length * 0.5, corner);
  var glints = WaterGlints(vec3f(0.0), vec3f(0.0), 0.0);
  if (vertex < 2u) { // 见 spriteLight：flat 的值只取自前两个顶点
    glints = waterGlints(middle, cameraRight());
  }
  let place = vec2f(corner.x * halfWidth, site.edge.y - position.y);
  return Stream(frame.viewProjection * vec4f(position, 1.0), place, glints.ambient, glints.lamp,
    vec4f(glints.side, flow, pixelWidth(middle), near), site.seed);
}

/** 一维的平滑噪声，0–1。 */
fn wander(position: f32, seed: u32) -> f32 {
  let cell = floor(position);
  let t = fract(position);
  let near = random2(bitcast<u32>(i32(cell)), seed).x;
  let far = random2(bitcast<u32>(i32(cell) + 1), seed).x;
  return mix(near, far, t * t * (3.0 - 2.0 * t));
}

/** 一条细流断开以后的短丝和水珠：排着队往下掉，越往下越稀、越散。返回覆盖和离中线多远（-1 到 1）。 */
fn beadCoverage(offset: f32, left: f32, sinceBreak: f32, width: f32, pixel: f32, seed: u32) -> vec2f {
  let queue = left * 30.0;
  let cell = i32(floor(queue));
  let chance = random4(bitcast<u32>(cell), seed + 7u);
  if (chance.x > max(0.92 - 0.6 * sinceBreak, 0.45)) {
    return vec2f(0.0);
  }
  let along = (fract(queue) - 0.35 - 0.3 * chance.y) / (0.1 + 0.24 * chance.z);
  let size = width * (0.5 + 0.6 * chance.w);
  let drawn = max(size, pixel * 0.6);
  let across = (offset - (chance.z - 0.5) * 0.12 * sinceBreak) / drawn;
  return vec2f(smoothstep(1.0, 0.5, length(vec2f(across, along))) * threadFade(size, drawn), across);
}

/** 一段圆水柱的颜色。across 是离中线多远，-1 到 1；halfWidth 是半宽，米。 */
fn waterThread(stream: Stream, across: f32, halfWidth: f32, sparkle: f32) -> vec3f {
  let pixels = halfWidth / stream.shape.z;
  let bend = -across * abs(across) * min(pixels * BEND, MAX_BEND_PIXELS);
  let uv = (stream.position.xy + vec2f(bend, 0.0)) * frame.inverseResolution;
  let through = textureSampleLevel(background, linearClamp, uv, 0.0).rgb;
  // 细到只剩一两个像素时分不出边和中间，按平均算；远处的水帘看着是一道淡淡的亮线。
  let resolved = smoothstep(0.8, 2.5, pixels);
  let edge = smoothstep(0.45, 0.95, abs(across)) * resolved;
  let lampOffset = (across - 0.6 * stream.shape.x) / 0.14;
  let glint = mix(0.15, exp(-lampOffset * lampOffset), resolved) * sparkle;
  let blurred = stream.ambient * dripLook.brightness * 0.5 * (1.0 - resolved);
  return mix(through, max(through, stream.ambient), edge * 0.6) + stream.lamp * glint + blurred;
}

@fragment
fn fragmentMain(stream: Stream) -> @location(0) vec4f {
  let flow = stream.shape.y;
  let pixel = stream.shape.z;
  let fallen = max(stream.place.y, 0.0);
  let t = sqrt(2.0 * fallen / GRAVITY);
  let left = frame.time - t;
  var coverage = 0.0;
  var across = 0.0;
  var halfWidth = 0.0;
  var sparkle = 0.0;
  for (var i = 0u; i < FILAMENTS; i++) {
    let seed = stream.seed + i * 131u;
    let chance = random4(seed, 3u);
    // 刚离开檐口时贴在一起，边落边慢慢散开。
    let sway = (wander(left * 5.0, seed) - 0.5) + 0.6 * (wander(left * 13.0, seed + 1u) - 0.5);
    let center = (sway * (0.3 + 2.0 * t) + (chance.w - 0.5) * 1.4) * dripLook.streamWidth;
    // 同样多的水，越快越细。
    let pulse = wander(left * 11.0, seed + 2u);
    let thickness = dripLook.width * (0.4 + 1.2 * chance.x * chance.x) * (0.6 + 0.8 * pulse) * sqrt(flow) / sqrt(1.0 + 5.0 * t);
    let offset = stream.place.x - center;
    // 每条在自己的高度断开，断之前先收细；水越少断得越早。
    let sinceBreak = t - (0.12 + 0.26 * chance.y) * smoothstep(0.0, 0.5, flow) - 0.2 * (pulse - 0.5);
    let joined = 1.0 - smoothstep(-0.03, 0.03, sinceBreak);
    let necked = thickness * mix(1.0, 0.35, smoothstep(-0.16, 0.0, sinceBreak));
    let strandDrawn = max(necked, pixel * 0.6);
    let strand = smoothstep(1.0, 0.8, abs(offset) / strandDrawn) * joined * threadFade(necked, strandDrawn);
    let beads = beadCoverage(offset, left, max(sinceBreak, 0.0), thickness, pixel, seed);
    let falling = beads.x * (1.0 - joined);
    let mine = max(strand, falling);
    if (mine > coverage) {
      coverage = mine;
      across = clamp(select(beads.y, offset / strandDrawn, strand >= falling), -1.0, 1.0);
      halfWidth = thickness;
      sparkle = smoothstep(0.35, 0.75, wander(left * 23.0, seed + 5u));
    }
  }
  coverage *= smoothstep(0.0, 0.03, fallen) * stream.shape.w;
  if (coverage < 0.004) {
    discard;
  }
  return vec4f(waterThread(stream, across, halfWidth, sparkle) * coverage, coverage);
}
