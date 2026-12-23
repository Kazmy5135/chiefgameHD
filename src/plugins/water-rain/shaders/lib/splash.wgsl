// 水花的样子。落点往外甩出一圈水舌，每根按抛物线飞，根部连着水面，后半程断成水珠。
// 打在不同的东西上不一样：
//   铜皮：又薄又快，贴着面弹开，带一层水雾
//   木板：几根粗短的，低，钝
//   水面：一圈高的水冠，回落后中间窜起一根水柱
#include "plugins/water-rain/shaders/lib/random.wgsl"

const SPLASH_METAL = 0u;
const SPLASH_WOOD = 1u;
const SPLASH_WATER = 2u;
const TAU = 6.2831853;

struct SplashStyle {
  tongues: u32,
  /** 水舌多粗、往外飞多远、弹多高，以方片边长为 1。 */
  thickness: f32,
  reach: f32,
  lift: f32,
  /** 水舌之间连着的薄壁。 */
  wall: f32,
  mist: f32,
  jet: f32,
}

fn splashStyle(kind: u32) -> SplashStyle {
  switch (kind) {
    case SPLASH_METAL: { return SplashStyle(12u, 0.01, 1.0, 0.36, 0.0, 0.3, 0.0); }
    case SPLASH_WOOD: { return SplashStyle(7u, 0.02, 0.8, 0.42, 0.12, 0.1, 0.0); }
    default: { return SplashStyle(11u, 0.014, 0.75, 0.55, 0.3, 0.1, 0.5); }
  }
}

/** 离线段多远（x），最近处在线段的几成（y）。 */
fn segmentDistance(point: vec2f, start: vec2f, end: vec2f) -> vec2f {
  let span = end - start;
  let along = clamp(dot(point - start, span) / max(dot(span, span), 1e-6), 0.0, 1.0);
  return vec2f(distance(point, start + span * along), along);
}

/**
 * point 以落点为原点、方片边长为 1。tilt 是俯视的程度：0 平着看，1 从正上方看，水冠的圆口随之张开。
 * soft 是一个像素多大，用来抗锯齿。life 从 0 到 1。返回水的厚薄。
 */
fn splashCoverage(point: vec2f, life: f32, kind: u32, seed: u32, tilt: f32, soft: f32) -> f32 {
  let style = splashStyle(kind);
  let thinning = 1.0 - 0.6 * life;
  let phase = random2(seed, 40u).x;
  let mouth = 0.07 + 0.3 * sqrt(life);
  var coverage = 0.0;
  for (var i = 0u; i < style.tongues; i++) {
    let chance = random4(seed, i);
    let angle = (f32(i) + phase + chance.x * 0.9) / f32(style.tongues) * TAU;
    let speed = 0.55 + 0.75 * chance.y;
    let flight = min(life * (0.85 + 0.4 * chance.z), 1.0);
    let height = style.lift * (0.45 + 0.75 * chance.w) * 4.0 * flight * (1.0 - flight);
    let across = vec2f(cos(angle), sin(angle) * tilt);
    // 根在圆口上，梢往外甩得更远，所以整圈是张开的。
    let tip = across * (mouth + style.reach * speed * (0.18 + 0.82 * flight)) + vec2f(0.0, height);
    let root = across * mouth;
    let nearest = segmentDistance(point, root, tip);
    let width = style.thickness * (1.15 - 0.75 * nearest.y) * thinning;
    // 后半程根部先断，只剩头上一颗水珠。
    let attached = smoothstep(0.75, 0.35, life + 0.45 * (1.0 - nearest.y) * step(0.4, life));
    coverage = max(coverage, smoothstep(width + soft, width - soft, nearest.x) * attached * (0.35 + 0.5 * chance.z));
    let bead = style.thickness * (0.8 + 1.1 * chance.z * chance.z) * thinning;
    coverage = max(coverage, smoothstep(bead + soft, bead - soft, distance(point, tip)) * (1.0 - life * life));
  }

  // 水舌之间的薄壁，下密上疏。
  let ring = length(point / vec2f(1.0, max(tilt, 0.12)));
  let rise = style.lift * 0.5 * sin(min(life * 1.6, 1.0) * 3.14159);
  let sheet = smoothstep(mouth * 1.25, mouth * 0.9, abs(point.x)) * smoothstep(rise, 0.0, point.y)
    * smoothstep(-mouth * tilt - soft, -mouth * tilt + soft, point.y);
  let rim = (ring - mouth) / 0.06;
  coverage += (style.wall * sheet + 0.35 * style.wall * exp(-rim * rim)) * (1.0 - life);

  let jetLife = clamp((life - 0.4) / 0.6, 0.0, 1.0);
  let jetHeight = 0.6 * sin(jetLife * 3.14159);
  let jet = segmentDistance(point, vec2f(0.0), vec2f(0.0, jetHeight));
  let jetWidth = 0.03 * (1.1 - 0.6 * jet.y);
  coverage += style.jet * smoothstep(jetWidth + soft, jetWidth - soft, jet.x) * step(0.4, life);

  let spray = length(point * vec2f(0.8, 1.6)) / (0.2 + 0.7 * life);
  coverage += style.mist * exp(-spray * spray * 3.0) * (1.0 - life) * (1.0 - life);
  return min(coverage, 1.0);
}
