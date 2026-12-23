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
  @location(3) @interpolate(flat) form: u32,
  @location(4) @interpolate(flat) seed: u32,
  /** 俯视的程度、一个像素相当于方片半宽的几成、往一边歪多少。 */
  @location(5) @interpolate(flat) view: vec3f,
}

/** 要画的一朵水花。 */
struct SplashEvent {
  center: vec3f,
  /** 方片半宽，米。 */
  size: f32,
  life: f32,
  form: u32,
  seed: u32,
  /** 比周围的光亮几倍。 */
  brightness: f32,
}

fn hiddenSplash() -> Splash {
  return Splash(vec4f(0.0, 0.0, -1.0, 1.0), vec2f(0.0), vec3f(0.0), 0.0, 0u, 0u, vec3f(0.0));
}

fn splashVertex(vertex: u32, event: SplashEvent) -> Splash {
  // 方片往相机挪了 0.6 倍半宽，最远的角离落点不到 2.3 倍。
  // 贴着镜头的水花会糊成一大片白，不画。
  let tooClose = distance(event.center, frame.cameraPosition) < 1.2;
  if (tooClose || isOffscreen(event.center, event.size * 2.3 + 0.004)) {
    return hiddenSplash();
  }
  let corner = quadCorner(vertex);
  // 往下多留一截，装靠近相机的那半圈。
  let point = vec2f(corner.x, corner.y * 0.75 + 0.35);
  let center = event.center + vec3f(0.0, 0.004, 0.0);
  // 往相机挪一点，靠近相机的那半圈才不会被水面切掉。
  let lifted = center + normalize(frame.cameraPosition - center) * event.size * 0.6;
  let position = lifted + (cameraRight() * point.x + cameraUp() * point.y) * event.size;
  let light = spriteLight(vertex, center + vec3f(0.0, event.size * 0.4, 0.0), normalize(center - frame.cameraPosition), 0.5);
  let lean = (random2(event.seed, 95u).x - 0.5) * 0.9 + dot(frame.wind, cameraRight()) * 0.1;
  return Splash(
    frame.viewProjection * vec4f(position, 1.0), point, light * event.brightness, event.life, event.form, event.seed,
    vec3f(abs(cameraForward().y), pixelWidth(center) / event.size, lean));
}

@fragment
fn fragmentMain(splash: Splash) -> @location(0) vec4f {
  let shape = SplashShape(splash.form, splash.seed, splash.life, splash.view.x, splash.view.y, splash.view.z);
  let coverage = splashCoverage(splash.point, shape);
  return vec4f(splash.light * coverage, coverage * 0.5);
}
