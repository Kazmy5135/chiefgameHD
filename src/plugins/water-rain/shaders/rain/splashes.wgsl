// 雨点打出的水花。落点取自挡雨深度图，所以屋顶、木板、怪的背上都有，檐下没有。
// check: SHADOW_SAMPLES=1
#include "plugins/water-rain/shaders/lib/local_rain.wgsl"
#include "plugins/water-rain/shaders/lib/rain_impact.wgsl"
#include "plugins/water-rain/shaders/rain/splash_sprite.wgsl"

struct Splashes {
  radius: f32,
  /** 铜皮、木板、水面上的水花高度，米。 */
  heights: vec3f,
  brightness: f32,
}
@group(1) @binding(0) var<uniform> splashes: Splashes;
@group(1) @binding(102) var gMaterial: texture_2d<f32>;

/** 落点的材质直接查屏幕上那个像素；被挡住看不见的，画出来也会被深度剔掉，查错了没关系。 */
fn surfaceKind(position: vec3f) -> u32 {
  if (position.y < 0.01) {
    return SPLASH_WATER;
  }
  let clip = frame.viewProjection * vec4f(position, 1.0);
  let uv = uvFromClip(clip.xy / max(clip.w, frame.near));
  let size = vec2f(textureDimensions(gMaterial));
  let metallic = textureLoad(gMaterial, clamp(vec2i(uv * size), vec2i(0), vec2i(size) - 1), 0).g;
  return select(SPLASH_WOOD, SPLASH_METAL, metallic > 0.5);
}

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Splash {
  let timing = random2(instance, 5u);
  let duration = mix(0.16, 0.34, timing.y);
  let clock = frame.time / duration + timing.x;
  let chance = random4(instance, u32(floor(clock)) + 1000u);
  // 三圈各占三分之一，越近越密；落点固定在世界上，相机走动时不会跟着飘。
  let radius = splashes.radius / f32(1u << (instance % 3u));
  let eye = frame.cameraPosition.xz;
  let aim = eye + (fract(chance.xy - eye / (2.0 * radius)) - 0.5) * 2.0 * radius;
  let center = rainImpact(aim);
  if (chance.z > localRain(center)) {
    return hiddenSplash();
  }
  let kind = surfaceKind(center);
  let height = splashes.heights[kind] * (0.5 + 0.9 * chance.w * chance.w);
  // 小到不足两个像素就不画，远处的水花交给雨幕和波纹。
  let toCamera = center - frame.cameraPosition;
  if (height < pixelWidth(center) * 2.0 || dot(toCamera, toCamera) < 0.25) {
    return hiddenSplash();
  }
  let seed = hash2u(vec2u(instance, u32(floor(clock)))).x;
  let brightness = splashes.brightness * (0.35 + 0.65 * chance.w); // 小水花水少，更淡
  return splashVertex(vertex, center + vec3f(0.0, 0.004, 0.0), height, fract(clock), kind, seed, brightness);
}
