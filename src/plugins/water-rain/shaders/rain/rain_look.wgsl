// 雨丝和雨幕共用的参数。
// check: SHADOW_SAMPLES=1
#include "plugins/water-rain/shaders/lib/billboard.wgsl"
#include "plugins/water-rain/shaders/lib/random.wgsl"
#include "plugins/water-rain/shaders/lib/scatter_light.wgsl"
#include "plugins/water-rain/shaders/lib/local_rain.wgsl"
#include "engine/shaders/rain_shelter.wgsl"

struct RainLook {
  color: vec3f,
  opacity: f32,
  /** 几层雨幕各在多远。 */
  sheets: vec3f,
  radius: f32,
  fallSpeed: f32,
  width: f32,
  shutter: f32,
  /** 雨滴比周围亮几倍。 */
  brightness: f32,
}
@group(1) @binding(0) var<uniform> rainLook: RainLook;

/** 每下落一米，被风带着横走多少。 */
fn rainSlant() -> vec2f {
  return frame.wind.xz / rainLook.fallSpeed;
}
