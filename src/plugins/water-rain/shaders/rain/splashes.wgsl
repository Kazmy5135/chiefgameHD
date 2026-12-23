// 雨点打出的水花。落点取自挡雨深度图，所以屋顶、木板、怪的背上都有，檐下没有。
// check: SHADOW_SAMPLES=1
#include "plugins/water-rain/shaders/lib/local_rain.wgsl"
#include "plugins/water-rain/shaders/lib/rain_impact.wgsl"
#include "plugins/water-rain/shaders/rain/splash_sprite.wgsl"

struct Splashes {
  radius: f32,
  /** 铜皮、木板、水面上的水花半宽，米。 */
  sizes: vec3f,
  brightness: f32,
}
@group(1) @binding(0) var<uniform> splashes: Splashes;
@group(1) @binding(102) var gMaterial: texture_2d<f32>;

/** 落点的材质直接查屏幕上那个像素；被挡住看不见的，画出来也会被深度剔掉，查错了没关系。 */
fn surfaceKind(position: vec3f) -> u32 {
  if (heightAboveWater(position) < 0.01) {
    return SPLASH_WATER;
  }
  let clip = frame.viewProjection * vec4f(position, 1.0);
  let uv = uvFromClip(clip.xy / max(clip.w, frame.near));
  let size = vec2f(textureDimensions(gMaterial));
  let metallic = textureLoad(gMaterial, clamp(vec2i(uv * size), vec2i(0), vec2i(size) - 1), 0).g;
  return select(SPLASH_WOOD, SPLASH_METAL, metallic > 0.5);
}

/**
 * 落点那块面背对着镜头，比如人在檐下抬头看见的屋顶外皮。
 * 水花往镜头挪过一点，不剔掉就会穿过薄铁皮，在顶棚里面露出一片白点。
 */
fn facesAway(center: vec3f, aim: vec2f) -> bool {
  if (center.y <= frame.cameraPosition.y) {
    return false;
  }
  let step = shelterFrame.texelSize * 2.0;
  let alongX = rainImpact(aim + vec2f(step, 0.0)) - center;
  let alongZ = rainImpact(aim + vec2f(0.0, step)) - center;
  return dot(cross(alongZ, alongX), frame.cameraPosition - center) < 0.0;
}

/** 每六个里有一个画成远处的薄沫。 */
const MIST_SHARE = 6u;
/** 薄沫铺到近处的几倍远，每片半宽多少米。 */
const MIST_REACH = 1.8;
const MIST_SIZE = 0.38;

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Splash {
  let isMist = instance % MIST_SHARE == 0u;
  let timing = random2(instance, 5u);
  let duration = select(mix(0.15, 0.36, timing.y), 0.7, isMist);
  let clock = frame.time / duration + timing.x;
  let seed = hash2u(vec2u(instance, u32(floor(clock)))).x;
  let chance = random4(seed, 1000u);
  // 每个槽管的范围大小不一，近处密、远处疏，中间没有界线；落点固定在世界上，相机走动时不会跟着飘。
  let radius = splashes.radius * select(exp2(-2.0 * random2(instance, 6u).x), MIST_REACH, isMist);
  // 镜头背后的看不见，整片往前挪；平视时挪得最多，俯视时不挪。
  let middle = frame.cameraPosition.xz + cameraForward().xz * radius * 0.75;
  let aim = middle + (fract(chance.xy - middle / (2.0 * radius)) - 0.5) * 2.0 * radius;
  let center = rainImpact(aim);
  let away = distance(center, frame.cameraPosition);
  if (chance.z > localRain(center) || away < 0.5 || facesAway(center, aim)) {
    return hiddenSplash();
  }
  let life = fract(clock);
  let kind = surfaceKind(center);
  if (isMist) {
    // 水面自己会画一层沫子；近处看得清单朵，用不着薄沫。
    let fade = smoothstep(0.35, 0.8, away / splashes.radius) * (1.0 - smoothstep(0.75, 1.0, away / radius));
    if (kind == SPLASH_WATER || fade < 0.02) {
      return hiddenSplash();
    }
    return splashVertex(vertex, SplashEvent(center, MIST_SIZE, life, FORM_MIST, seed, splashes.brightness * 0.045 * fade));
  }
  let form = splashForm(kind, chance.w);
  // 多数很小，偶尔一朵大的。
  let scale = exp2(mix(-1.5, 1.3, chance.w * chance.w * chance.w));
  let size = splashes.sizes[kind] * scale;
  // 小到不足两个像素就不画，远处的水花交给薄沫、雨幕和波纹。
  if (size < pixelWidth(center) * 2.0) {
    return hiddenSplash();
  }
  // 远处的细滴比像素还小，会被抹淡，要补回来；近处看得清一颗颗，照样亮就成了白针。
  let gathered = mix(0.2, 1.6, smoothstep(2.0, 9.0, away));
  // 浓淡和大小各随各的，差出好几倍，才不像一地碎纸片；远处一朵朵隐去，只剩雾。
  let weight = random2(seed, 1002u).x;
  let far = 1.0 - smoothstep(0.6, 1.0, away / splashes.radius);
  // 镜头贴着水面时，远处的水花全挤在一条线上，叠起来是一道白边；越平着看越淡。
  let slant = abs(frame.cameraPosition.y - center.y) / away;
  let crowded = mix(0.15, 1.0, smoothstep(0.01, 0.12, slant));
  let brightness = splashes.brightness * gathered * mix(0.2, 1.0, weight) * far * crowded;
  return splashVertex(vertex, SplashEvent(center, size, life, form, seed, brightness));
}
