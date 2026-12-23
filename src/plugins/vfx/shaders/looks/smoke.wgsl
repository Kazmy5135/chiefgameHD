// 汽和烟：形状来自模拟好的序列图，六个方向的受光按每个粒子收到的光合成。
#include "plugins/vfx/shaders/lib/blackbody.wgsl"
#include "plugins/vfx/shaders/lib/noise_volume.wgsl"
#include "plugins/vfx/shaders/lib/sprite_vertex.wgsl"
#include "plugins/vfx/shaders/lib/scene_depth.wgsl"

const MAX_FLIPBOOKS = 8;
// 胀大了的汽会碰到格子的边，离边这么近就开始变薄，不然会被直直切掉一块
const BORDER_FADE = 0.22;

struct FlipbookTable {
  // 列数、行数、运动矢量的倍数
  books: array<vec4f, MAX_FLIPBOOKS>,
}

// 每套序列图占两层：偶数层是右、上、后三个方向的受光加不透明度，奇数层是左、下、前
@group(1) @binding(3) var flipbookLight: texture_2d_array<f32>;
@group(1) @binding(4) var flipbookMotion: texture_2d_array<f32>;
@group(1) @binding(5) var<uniform> flipbooks: FlipbookTable;

struct SmokeSample {
  // 右、上、后
  positive: vec3f,
  // 左、下、前
  negative: vec3f,
  opticalDepth: f32,
}

struct FlipbookFrame {
  layer: u32,
  cell: vec2f,
  scale: vec2f,
}

fn frameAt(book: u32, index: f32) -> FlipbookFrame {
  let columns = flipbooks.books[book].x;
  let rows = flipbooks.books[book].y;
  return FlipbookFrame(book, vec2f(index % columns, floor(index / columns)), 1.0 / vec2f(columns, rows));
}

// 不越过格子的边，免得采到相邻的帧
fn atlasUv(book: FlipbookFrame, uv: vec2f) -> vec2f {
  return (book.cell + clamp(uv, vec2f(0.01), vec2f(0.99))) * book.scale;
}

// 相邻两帧各自沿运动矢量推到同一时刻再混合，形状是流过去的，不是叠化
// dx、dy 是 uv 在相邻像素间的变化，选 mip 用
fn sampleFlipbook(book: u32, uv: vec2f, dx: vec2f, dy: vec2f, life: f32) -> SmokeSample {
  let count = flipbooks.books[book].x * flipbooks.books[book].y;
  let time = saturate(life) * (count - 1.0);
  let first = min(floor(time), count - 2.0);
  let blend = time - first;
  let current = frameAt(book, first);
  let next = frameAt(book, first + 1.0);
  let motionScale = flipbooks.books[book].z;
  let motionCurrent = sampleMotion(current, uv) * motionScale;
  let motionNext = sampleMotion(next, uv) * motionScale;
  let uvCurrent = atlasUv(current, uv - motionCurrent * blend);
  let uvNext = atlasUv(next, uv + motionNext * (1.0 - blend));
  let gradientX = dx * current.scale;
  let gradientY = dy * current.scale;
  let positive = mix(
    textureSampleGrad(flipbookLight, linearClamp, uvCurrent, book * 2u, gradientX, gradientY),
    textureSampleGrad(flipbookLight, linearClamp, uvNext, book * 2u, gradientX, gradientY),
    blend,
  );
  let negative = mix(
    textureSampleGrad(flipbookLight, linearClamp, uvCurrent, book * 2u + 1u, gradientX, gradientY),
    textureSampleGrad(flipbookLight, linearClamp, uvNext, book * 2u + 1u, gradientX, gradientY),
    blend,
  );
  return SmokeSample(positive.rgb, negative.rgb, -log(1.0 - min(positive.a, 0.995)));
}

fn sampleMotion(cell: FlipbookFrame, uv: vec2f) -> vec2f {
  return textureSampleLevel(flipbookMotion, linearClamp, atlasUv(cell, uv), cell.layer, 0.0).rg * 2.0 - 1.0;
}

// 火：热气越厚的地方越热越亮，边上先冷成暗红，再冷就只剩烟。depth 是这一点的厚度，detail 是 0–1 的花纹
fn fireGlow(layer: u32, warmth: f32, depth: f32, detail: f32) -> vec3f {
  let luminance = layers[layer].look.z;
  if (luminance == 0.0) {
    return vec3f(0.0);
  }
  let hottest = layers[layer].temperature;
  let temperature = hottest * warmth * (0.74 + 0.2 * smoothstep(0.1, 1.4, depth) + 0.14 * detail);
  return blackbodyColor(temperature) * blackbodyBrightness(temperature, hottest) * luminance * frame.exposure;
}

// sceneDepth：身后不透明表面的观察深度
fn shadeSmoke(sprite: Sprite, particle: Particle, footprint: Footprint, sceneDepth: f32) -> vec4f {
  let layer = particle.layer;
  let life = lifeFraction(particle);
  let uv = vec2f(sprite.local.x, -sprite.local.y) * 0.5 + 0.5;
  let shape = sampleFlipbook(layers[layer].flipbook, uv, footprint.dx * vec2f(0.5, -0.5), footprint.dy * vec2f(0.5, -0.5), life);

  // 变淡先靠薄的地方断开；快散尽时剩下的也要跟着变薄，不然会留下一片片孤零零的小卷
  let opacity = sprite.curves.y;
  let erosion = layers[layer].look.x;
  let detail = sampleShapeNoise(sprite.worldPosition * 5.0 + vec3f(f32(particle.seed & 63u), particle.age * 0.4, 0.0));
  let threshold = erosion * (1.0 - opacity) * (0.5 + 1.6 * detail.g);
  let firmness = erosion * smoothstep(0.0, 0.55, opacity);
  let torn = max(shape.opticalDepth - threshold, 0.0) * mix(opacity, 1.0, firmness);
  let border = 1.0 - max(abs(sprite.local.x), abs(sprite.local.y));
  let inside = smoothstep(0.0, BORDER_FADE, border);
  let depth = torn * inside * layers[layer].strength * mix(1.0, 0.4 + 1.2 * detail.a, 0.5);

  // 汽团当成一个球：只有露在表面前面、相机前面的那一截算数
  let edge = saturate(1.0 - dot(sprite.local, sprite.local));
  let halfThickness = sprite.extent.x * (0.25 + 0.75 * sqrt(edge));
  let viewDepth = viewDepthOf(sprite.worldPosition);
  let shown = exposedFraction(sceneDepth, viewDepth, halfThickness) * clearOfPuff(viewDepth, sprite.extent.x);
  let alpha = 1.0 - exp(-depth * shown);

  let light = &particleLights[sprite.slot].axes;
  let color = shape.positive.r * unpackSharedExponent((*light)[AXIS_RIGHT])
    + shape.negative.r * unpackSharedExponent((*light)[AXIS_LEFT])
    + shape.positive.g * unpackSharedExponent((*light)[AXIS_UP])
    + shape.negative.g * unpackSharedExponent((*light)[AXIS_DOWN])
    + shape.positive.b * unpackSharedExponent((*light)[AXIS_BACK])
    + shape.negative.b * unpackSharedExponent((*light)[AXIS_FRONT]);
  return vec4f(color * layers[layer].color + fireGlow(layer, sprite.curves.z, depth, detail.g), alpha);
}
