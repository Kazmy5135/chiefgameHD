// check: SHADOW_SAMPLES=4u
// 稠的液滴和流痕：由厚度推出凸起的表面，再走引擎的完整光照，所以有真的高光。
#include "engine/shaders/noise.wgsl"
#include "plugins/vfx/shaders/lib/lit_surface.wgsl"

// 表面高度，0–1；0 以下没有液体
fn liquidHeight(local: vec2f, particle: Particle, slenderness: f32) -> f32 {
  let phase = f32(particle.seed & 1023u) * 0.71;
  // 飞着的时候被表面张力拉圆，粘上以后边缘才不规则
  let roughness = select(0.18, 0.55, particle.isStuck != 0u);
  let bumps = gradientNoise(vec3f(local * vec2f(1.1, 1.1 * min(slenderness, 3.0)), phase)) * roughness;
  // 一头是鼓的滴头，一头是越来越细的尾巴。飞着时 +Y 是前进方向，粘着时 +Y 是来处
  let towardsTail = select(-local.y, local.y, particle.isStuck != 0u);
  let tail = mix(1.0, 0.3, smoothstep(-0.3, 1.0, towardsTail) * saturate(slenderness - 1.0));
  let p = vec2f(local.x / tail, local.y);
  return 0.9 - dot(p, p) + bumps;
}

fn shadeLiquid(sprite: Sprite, particle: Particle, footprint: Footprint) -> vec4f {
  let layer = particle.layer;
  let slenderness = sprite.extent.y / sprite.extent.x;
  let height = liquidHeight(sprite.local, particle, slenderness);
  let e = 0.06;
  let gradient = vec2f(
    liquidHeight(sprite.local + vec2f(e, 0.0), particle, slenderness) - height,
    liquidHeight(sprite.local + vec2f(0.0, e), particle, slenderness) - height,
  ) / e;
  let heightPerPixel = abs(dot(gradient, footprint.dx)) + abs(dot(gradient, footprint.dy));
  let coverage = saturate(height / max(heightPerPixel, 1e-3)) * saturate(sprite.curves.y);
  let right = cross(sprite.axisUp, sprite.axisFront);
  // 粘在面上的更扁
  let bulge = select(0.8, 0.45, particle.isStuck != 0u) / sqrt(max(height, 0.05));
  let slope = vec2f(gradient.x, gradient.y / slenderness) * bulge;

  let normal = normalize(sprite.axisFront - right * slope.x - sprite.axisUp * slope.y);
  let radiance = shadeLitSurface(sprite, normal, layers[layer].color, layers[layer].look.x);
  return vec4f(radiance, coverage * exposedThin(sprite.position.xy, viewDepthOf(sprite.worldPosition)));
}
