// 水花方片的顶点和片元，雨点和滴水共用。
// check: SHADOW_SAMPLES=1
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
  /** 俯视的程度，和一个像素相当于方片的几成。 */
  @location(5) @interpolate(flat) shape: vec2f,
}

fn hiddenSplash() -> Splash {
  return Splash(vec4f(0.0, 0.0, -1.0, 1.0), vec2f(0.0), vec3f(0.0), 0.0, 0u, 0u, vec2f(0.0));
}

fn splashVertex(vertex: u32, center: vec3f, height: f32, life: f32, kind: u32, seed: u32, brightness: f32) -> Splash {
  let corner = quadCorner(vertex);
  let up = cameraUp();
  // 往下多留一截，装水冠靠近相机的那半圈。
  let point = vec2f(corner.x, corner.y * 0.75 + 0.35);
  // 往相机挪一点，靠近相机的那半圈才不会被水面切掉。
  let lifted = center + normalize(frame.cameraPosition - center) * height * 0.6;
  let position = lifted + (cameraRight() * point.x + up * point.y) * height;
  let light = scatteredLight(center + vec3f(0.0, height * 0.5, 0.0), normalize(center - frame.cameraPosition));
  return Splash(frame.viewProjection * vec4f(position, 1.0), point, light * brightness, life, kind, seed, vec2f(abs(cameraForward().y), pixelWidth(center) / height));
}

@fragment
fn fragmentMain(splash: Splash) -> @location(0) vec4f {
  let coverage = splashCoverage(splash.point, splash.life, splash.kind, splash.seed, splash.shape.x, splash.shape.y);
  return vec4f(splash.light * coverage, coverage * 0.45);
}
