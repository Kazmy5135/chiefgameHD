// 水花的样子。雨点砸出来的东西多数很小很碎，先挑形态再画：
//   碎滴   水面上三成，中等的雨点砸出来的，一蓬低低乱飞的小滴。木板上短而闷；铜皮、铁皮上更细更平，带一层贴着面的细雾
//   皇冠   水面上两成，重的雨点才有，几根往外翻的细水舌，参差不齐
//   小坑   剩下的，最轻的和最重的：一道残缺的坑沿，有的中间弹起一根细水柱，顶上甩出一两颗水珠
//   薄沫   远处看不出单朵，只剩一层贴着面的白
#include "engine/shaders/math.wgsl"
#include "plugins/water-rain/shaders/lib/random.wgsl"

const SPLASH_METAL = 0u;
const SPLASH_WOOD = 1u;
const SPLASH_WATER = 2u;

const FORM_PIT = 0u;
const FORM_BURST = 1u;
const FORM_SPARK = 2u;
const FORM_CROWN = 3u;
const FORM_MIST = 4u;

/** 一朵水花。长度都以方片半宽为 1，落点是原点。 */
struct SplashShape {
  form: u32,
  seed: u32,
  /** 0 到 1。 */
  life: f32,
  /** 俯视的程度：0 平着看，1 从正上方看，贴着面的圈随之张开。 */
  tilt: f32,
  /** 一个像素多大，用来抗锯齿。 */
  soft: f32,
  /** 整朵往一边歪多少，每升高 1 往横里偏这么多。 */
  lean: f32,
}

/** force 是这滴雨砸得多重，0–1，也决定个头：轻的只是一圈水纹或几点碎滴，重的翻起水冠，最重的几滴弹起水柱。 */
fn splashForm(kind: u32, force: f32) -> u32 {
  if (kind == SPLASH_METAL) {
    return FORM_SPARK;
  }
  if (kind == SPLASH_WOOD) {
    return FORM_BURST;
  }
  if (force > 0.72 && force < 0.93) {
    return FORM_CROWN;
  }
  return select(FORM_PIT, FORM_BURST, force > 0.4 && force <= 0.72);
}

/** 离线段多远（x），最近处在线段的几成（y）。 */
fn segmentDistance(point: vec2f, start: vec2f, end: vec2f) -> vec2f {
  let span = end - start;
  let along = clamp(dot(point - start, span) / max(dot(span, span), 1e-6), 0.0, 1.0);
  return vec2f(distance(point, start + span * along), along);
}

/** width 是半宽。比一个像素还细的画成一个像素宽，按比例变淡。 */
fn strokeCoverage(distance: f32, width: f32, soft: f32) -> f32 {
  let drawn = max(width, soft * 0.5);
  return smoothstep(drawn + soft * 0.5, max(drawn - soft * 0.5, 0.0), distance) * width / drawn;
}

struct Spray {
  count: u32,
  /** 最远飞多远、最高弹多高、水滴多粗。 */
  reach: f32,
  lift: f32,
  width: f32,
}

/** 四下乱飞的小滴，按抛物线走，拖一小截尾巴。远近、高低、先后都不一样。 */
fn sprayCoverage(point: vec2f, shape: SplashShape, spray: Spray) -> f32 {
  var coverage = 0.0;
  for (var i = 0u; i < spray.count; i++) {
    let chance = random4(shape.seed, i);
    let other = random2(shape.seed, i + 64u);
    let start = other.x * 0.3;
    let flight = (shape.life - start) / (0.35 + 0.35 * chance.z);
    if (flight <= 0.0 || flight >= 1.0) {
      continue;
    }
    let angle = chance.x * 2.0 * PI;
    let far = vec2f(cos(angle), sin(angle) * shape.tilt) * spray.reach * (0.2 + 0.8 * chance.y);
    let high = spray.lift * (0.15 + 0.85 * chance.w * chance.w);
    let head = sprayPoint(far, high, flight, shape.lean);
    let tail = sprayPoint(far, high, max(flight - 0.05 - 0.14 * chance.z, 0.0), shape.lean);
    let nearest = segmentDistance(point, tail, head);
    let width = spray.width * (0.5 + 0.9 * other.y * other.y) * (0.35 + 0.65 * nearest.y);
    coverage = max(coverage, strokeCoverage(nearest.x, width, shape.soft) * (1.0 - flight * flight));
  }
  return coverage;
}

fn sprayPoint(far: vec2f, high: f32, flight: f32, lean: f32) -> vec2f {
  let height = high * 4.0 * flight * (1.0 - flight);
  return far * flight + vec2f(lean * high * flight, height);
}

/** 贴着面的一圈，seed 决定哪几段断开。 */
fn brokenRing(point: vec2f, radius: f32, width: f32, shape: SplashShape) -> f32 {
  let flat = point / vec2f(1.0, max(shape.tilt, 0.1));
  let phase = random4(shape.seed, 90u) * 2.0 * PI;
  let angle = atan2(flat.y, flat.x);
  let gaps = 0.5 + 0.3 * sin(angle * 2.0 + phase.x) + 0.35 * sin(angle * 5.0 + phase.y);
  let offset = (length(flat) - radius) / (width + shape.soft);
  return exp(-offset * offset) * saturate(gaps) * width / (width + shape.soft);
}

fn pitCoverage(point: vec2f, shape: SplashShape) -> f32 {
  let chance = random4(shape.seed, 80u);
  let life = shape.life;
  let open = brokenRing(point, 0.12 + 0.42 * sqrt(life), 0.018, shape) * (1.0 - life) * 0.35;

  // 坑合上以后水柱才弹起来；六成的雨点太小，弹不起来。
  let rise = saturate((life - 0.22) / 0.78) * step(0.6, chance.x);
  let top = (0.12 + 0.35 * chance.y * chance.y) * sin(rise * PI);
  let tip = vec2f(shape.lean * top, top);
  // 水柱上细下粗，中间扭一下，快落回去时从腰上断开。
  let bend = sin(point.y * 9.0 + chance.w * 6.0) * 0.02;
  let stem = segmentDistance(point - vec2f(bend, 0.0), vec2f(0.0), tip);
  let waist = 1.0 - smoothstep(0.55, 0.9, rise) * smoothstep(0.35, 0.05, abs(stem.y - 0.45));
  let foot = 1.0 - stem.y;
  let thickness = (0.005 + 0.007 * chance.z) * (0.5 + 2.2 * foot * foot * foot) * waist * (1.0 - 0.4 * rise);
  var coverage = max(open, strokeCoverage(stem.x, thickness, shape.soft) * step(0.02, top) * 0.8);

  // 水柱回落时，顶上那颗继续往上走。
  let gone = saturate((rise - 0.3) / 0.7);
  let bead = tip + vec2f(shape.lean, 1.0) * gone * (0.12 + 0.3 * chance.w);
  let size = (0.009 + 0.011 * chance.w) * step(0.3, rise) * step(rise, 0.95);
  coverage = max(coverage, strokeCoverage(distance(point, bead), size, shape.soft));
  return coverage;
}

/** 参差的水冠：几根水舌高矮差很多，有的缺着，根部连着一圈膜。 */
fn crownCoverage(point: vec2f, shape: SplashShape) -> f32 {
  const tongues = 9u;
  let life = shape.life;
  let mouth = 0.08 + 0.3 * sqrt(life);
  var coverage = brokenRing(point, mouth, 0.05, shape) * (1.0 - life) * 0.2;
  for (var i = 0u; i < tongues; i++) {
    let chance = random4(shape.seed, i);
    if (chance.w < 0.25) {
      continue;
    }
    let angle = (f32(i) + chance.x * 1.6) / f32(tongues) * 2.0 * PI;
    let flight = min(life * (0.8 + 0.5 * chance.z), 1.0);
    let across = vec2f(cos(angle), sin(angle) * shape.tilt);
    let height = (0.2 + 0.5 * chance.y * chance.w) * 4.0 * flight * (1.0 - flight);
    // 越往后越往外翻，不是一排竖着的齿。
    let tip = across * (mouth + (0.3 + 0.6 * chance.y) * flight) + vec2f(shape.lean * 0.3 * height, height);
    let nearest = segmentDistance(point, across * mouth, tip);
    // 后半程根部先断，只剩头上一颗。
    let attached = smoothstep(0.75, 0.35, life + 0.45 * (1.0 - nearest.y) * step(0.4, life));
    let width = 0.013 * (0.5 + chance.z) * (1.3 - 1.1 * nearest.y) * (1.0 - 0.6 * life);
    coverage = max(coverage, strokeCoverage(nearest.x, width, shape.soft) * attached * mix(0.35, 0.9, chance.x));
    let bead = 0.019 * chance.z * (1.0 - 0.5 * life);
    coverage = max(coverage, strokeCoverage(distance(point, tip), bead, shape.soft) * (1.0 - life * life));
  }
  return coverage;
}

/** 贴着面的一蓬细雾，下密上疏。 */
fn mistCoverage(point: vec2f, shape: SplashShape) -> f32 {
  let lobe = random2(shape.seed, 85u);
  let spread = 0.45 + 0.4 * shape.life;
  let across = (point.x - (lobe.x - 0.5) * 0.4) / spread;
  let above = point.y / select(0.5 * spread, 0.2 + shape.tilt * 0.5, point.y < 0.0);
  return exp(-3.0 * (across * across + above * above)) * sin(shape.life * PI);
}

/** 返回水的厚薄，0–1。 */
fn splashCoverage(point: vec2f, shape: SplashShape) -> f32 {
  switch (shape.form) {
    case FORM_PIT: { return pitCoverage(point, shape); }
    case FORM_BURST: {
      return max(sprayCoverage(point, shape, Spray(12u, 0.9, 0.55, 0.012)), mistCoverage(point, shape) * 0.02);
    }
    case FORM_SPARK: {
      let drops = sprayCoverage(point, shape, Spray(10u, 0.95, 0.35, 0.013));
      return max(drops, mistCoverage(point, shape) * 0.05);
    }
    case FORM_CROWN: { return max(crownCoverage(point, shape), mistCoverage(point, shape) * 0.02); }
    default: { return mistCoverage(point, shape); }
  }
}
