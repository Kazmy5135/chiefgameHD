// 水花的样子。打在不同的东西上不一样：
//   铜皮：又薄又快的一圈细珠，贴着面弹开，带一层水雾
//   木板：几颗大的，低，钝
//   水面：一圈水冠，回落后中间窜起一根水柱
#include "plugins/water-rain/shaders/lib/random.wgsl"

const SPLASH_METAL = 0u;
const SPLASH_WOOD = 1u;
const SPLASH_WATER = 2u;

struct SplashStyle {
  droplets: u32,
  dropletSize: f32,
  /** 往外飞多远、弹多高，以方片边长为 1。 */
  reach: f32,
  lift: f32,
  crown: f32,
  mist: f32,
  jet: f32,
}

fn splashStyle(kind: u32) -> SplashStyle {
  switch (kind) {
    case SPLASH_METAL: { return SplashStyle(9u, 0.018, 0.85, 0.55, 0.15, 0.35, 0.0); }
    case SPLASH_WOOD: { return SplashStyle(5u, 0.034, 0.6, 0.65, 0.3, 0.08, 0.0); }
    default: { return SplashStyle(9u, 0.022, 0.6, 0.8, 0.3, 0.08, 0.5); }
  }
}

/** point：x 从 -1 到 1，y 从 0（落点）到 1。life 从 0 到 1。返回水的厚薄。 */
fn splashCoverage(point: vec2f, life: f32, kind: u32, seed: u32) -> f32 {
  let style = splashStyle(kind);
  var coverage = 0.0;
  for (var i = 0u; i < style.droplets; i++) {
    let chance = random4(seed, i);
    let start = chance.z * 0.15;
    let t = clamp((life - start) / (1.0 - start), 0.0, 1.0);
    let center = vec2f((chance.x * 2.0 - 1.0) * style.reach * t, style.lift * (0.35 + 0.65 * chance.y) * 4.0 * t * (1.0 - t));
    // 沿飞行方向拉长一点，像快门拖出来的。
    let velocity = vec2f((chance.x * 2.0 - 1.0) * style.reach, style.lift * 4.0 * (1.0 - 2.0 * t));
    let along = normalize(velocity + vec2f(1e-4, 0.0));
    let offset = point - center;
    let stretched = vec2f(dot(offset, along) / 2.2, dot(offset, vec2f(-along.y, along.x)));
    let size = style.dropletSize * (0.6 + 0.8 * chance.w) * (1.0 - 0.5 * t);
    coverage += smoothstep(size, size * 0.3, length(stretched)) * (1.0 - t * t);
  }

  // 水冠：往外张开的一圈薄壁，侧面看是两道斜线，上沿不齐。
  let rise = sin(min(life * 1.7, 1.0) * 3.14159) * 0.42;
  let spike = random2(seed, u32(i32(floor(point.x * 9.0)) + 40)).x;
  let ragged = 0.35 + 0.65 * spike;
  let wall = abs(point.x) - (0.12 + 0.32 * life + point.y * 0.35);
  let inside = smoothstep(rise * ragged, rise * ragged * 0.6, point.y);
  coverage += style.crown * (exp(-wall * wall * 900.0) + 0.16 * step(wall, 0.0)) * inside * (1.0 - life);

  let jetLife = clamp((life - 0.4) / 0.6, 0.0, 1.0);
  let jetHeight = 0.5 * sin(jetLife * 3.14159);
  let jetWidth = 0.022 * (1.2 - point.y);
  coverage += style.jet * smoothstep(jetWidth, jetWidth * 0.4, abs(point.x)) * step(point.y, jetHeight) * step(0.4, life);

  let spray = length(point * vec2f(0.8, 1.6)) / (0.2 + 0.7 * life);
  coverage += style.mist * exp(-spray * spray * 3.0) * (1.0 - life) * (1.0 - life);
  return min(coverage, 1.0);
}
