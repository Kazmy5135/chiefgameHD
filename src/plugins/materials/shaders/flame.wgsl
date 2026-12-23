// 灯火：U 绕一圈，V 从火根 0 到火尖 1。根部发蓝，中间最亮，尖上发橙、变淡、抖得最厉害。
#include "engine/shaders/frame.wgsl"
#include "plugins/materials/shaders/lib/finish.wgsl"

struct MaterialParams {
  coreColor: vec3f,
  tipColor: vec3f,
  rootColor: vec3f,
  luminance: f32,
  // 米每秒，纹理往上走的速度，以火苗高度为 1。
  riseSpeed: f32,
  flickerAmount: f32,
}
@group(2) @binding(0) var<uniform> material: MaterialParams;
@group(2) @binding(1) var grungeMap: texture_2d<f32>;

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let m = material;
  let site = siteOf(input);
  let rise = frame.time * m.riseSpeed;
  let tongue = textureSampleGrad(
    grungeMap, anisotropicRepeat, vec2f(site.uv.x, site.uv.y * 0.35 - rise), site.uvDx, site.uvDy,
  ).r;
  // 整体亮度慢慢晃，不是闪。
  let sway = textureSampleLevel(grungeMap, anisotropicRepeat, vec2f(frame.time * 0.13, 0.5), 3.0).r;

  let height = saturate(site.uv.y + (tongue - 0.5) * m.flickerAmount * site.uv.y);
  let facing = saturate(dot(input.normal, input.viewDirection));
  var color = mix(m.rootColor, m.coreColor, smoothstep(0.02, 0.28, height));
  color = mix(color, m.tipColor, smoothstep(0.45, 1.0, height));
  let body = smoothstep(0.0, 0.2, height) * (1.0 - smoothstep(0.55, 1.0, height)) + 0.12;
  let brightness = body * mix(0.35, 1.0, facing) * (1.0 - m.flickerAmount * (0.5 - sway));

  var finish = bareFinish(vec3f(0.01), 1.0, 0.0);
  finish.emissive = color * m.luminance * brightness;
  var surface = finishSurface(input, site, finish);
  surface.opacity = saturate(facing * 1.6) * (1.0 - smoothstep(0.7, 1.0, height));
  return surface;
}
