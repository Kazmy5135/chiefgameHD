// 灯火：灯芯上方一滴形的薄焰，根部偏蓝，芯子亮，尖上抖。
#include "plugins/vfx/shaders/lib/blackbody.wgsl"
#include "plugins/vfx/shaders/lib/noise_volume.wgsl"
#include "plugins/vfx/shaders/lib/sprite_vertex.wgsl"
#include "plugins/vfx/shaders/lib/scene_depth.wgsl"

const FLAME_BASE_COLOR = vec3f(0.06, 0.16, 1.0);

fn shadeFlame(sprite: Sprite, particle: Particle) -> vec3f {
  let layer = particle.layer;
  let temperature = layers[layer].temperature;
  let flicker = layers[layer].look.x;
  let phase = vec3f(f32(particle.seed & 255u) * 0.37, 0.0, 0.0);
  let height = sprite.local.y * 0.5 + 0.5;

  // 扰动从根部往上跑，越高摆得越厉害
  let sway = sampleShapeNoise(phase + vec3f(0.0, height * 0.9 - frame.time * 1.7, 0.0)).b - 0.5;
  let gust = sampleShapeNoise(phase + vec3f(3.1, frame.time * 1.1, 0.0)).b - 0.5;
  let x = sprite.local.x + sway * height * height * flicker * 2.4;
  let tip = 0.86 + gust * flicker;
  let h = height / tip;

  // 滴形轮廓：根部收进灯芯，下三分之一最宽，往上收成尖
  let width = 0.62 * sqrt(saturate(h * 6.0)) * pow(saturate(1.0 - h), 0.75);
  let inside = saturate(1.0 - abs(x) / max(width, 1e-3));
  // 薄壳：视线穿过边上的焰更长，所以边不比芯子暗太多
  let sheet = smoothstep(0.0, 0.35, inside);
  let core = smoothstep(0.1, 0.9, inside) * smoothstep(0.12, 0.45, h);
  let glow = blackbodyColor(mix(temperature * 0.82, temperature, core)) * sheet * (0.25 + 0.75 * core);
  let base = FLAME_BASE_COLOR * sheet * smoothstep(0.35, 0.0, h) * 0.12;
  let radiance = layers[layer].strength * (1.0 + gust * flicker) * sprite.curves.y;
  return (glow + base) * radiance * exposedThin(sprite.position.xy, viewDepthOf(sprite.worldPosition));
}
