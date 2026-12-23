// 水花方片的顶点和片元，雨点和滴水共用。
#include "plugins/water-rain/shaders/lib/billboard.wgsl"
#include "plugins/water-rain/shaders/lib/scatter_light.wgsl"
#include "plugins/water-rain/shaders/lib/splash.wgsl"

struct Splash {
  @builtin(position) position: vec4f,
  @location(0) point: vec2f,
  @location(1) @interpolate(flat) light: vec3f,
  @location(2) @interpolate(flat) life: f32,
  @location(3) @interpolate(flat) kind: u32,
  @location(4) @interpolate(flat) seed: u32,
}

fn hiddenSplash() -> Splash {
  return Splash(vec4f(0.0, 0.0, -1.0, 1.0), vec2f(0.0), vec3f(0.0), 0.0, 0u, 0u);
}

fn splashVertex(vertex: u32, center: vec3f, height: f32, life: f32, kind: u32, seed: u32) -> Splash {
  let corner = quadCorner(vertex);
  // 从上往下看时把方片放倒一些，不至于变成一条线。
  let up = normalize(mix(vec3f(0.0, 1.0, 0.0), cameraUp(), 0.4));
  let point = vec2f(corner.x, corner.y * 0.5 + 0.5);
  let position = center + (cameraRight() * point.x + up * point.y) * height;
  let light = scatteredLight(center + vec3f(0.0, height * 0.5, 0.0), normalize(center - frame.cameraPosition));
  return Splash(frame.viewProjection * vec4f(position, 1.0), point, light, life, kind, seed);
}

@fragment
fn fragmentMain(splash: Splash) -> @location(0) vec4f {
  let coverage = splashCoverage(splash.point, splash.life, splash.kind, splash.seed);
  return vec4f(splash.light * coverage * 0.9, coverage * 0.45);
}
