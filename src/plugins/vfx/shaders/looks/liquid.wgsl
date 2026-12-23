// check: SHADOW_SAMPLES=4u
// 液滴、液股和流痕：由厚度推出凸起的表面，再走引擎的完整光照，所以有真的高光。
// 清的液体盖不住身后，但高光一分不少。
#include "engine/shaders/noise.wgsl"
#include "plugins/vfx/shaders/lib/lit_surface.wgsl"

// 表面高度，0–1；0 以下没有液体
fn liquidHeight(local: vec2f, particle: Particle, slenderness: f32) -> f32 {
  let phase = f32(particle.seed & 1023u) * 0.71;
  let isStuck = particle.contact == CONTACT_STUCK;
  // 飞着的时候被表面张力拉圆，粘上以后边缘才不规则
  let roughness = select(0.18, 0.55, isStuck);
  let shape = local * vec2f(1.1, 1.1 * min(slenderness, 3.0));
  // 溅开的一摊伸出一个个小尖，不是圆片
  let spikes = select(0.0, gradientNoise(vec3f(shape * 3.2, phase + 5.0)) * 0.9, isStuck);
  let bumps = gradientNoise(vec3f(shape, phase)) * roughness + spikes;
  // 一头是鼓的滴头，一头是越来越细的尾巴。飞着时 +Y 是前进方向，粘着时 +Y 是来处
  let towardsTail = select(-local.y, local.y, isStuck);
  let tail = mix(1.0, 0.3, smoothstep(-0.3, 1.0, towardsTail) * saturate(slenderness - 1.0));
  let p = vec2f(local.x / tail, local.y);
  // 一整片水飞出去以后越扯越碎：先破洞，再散成顺着去向拉长的水块。
  // 按噪声的正负挖，留下的是块；按绝对值挖会留下一圈圈细丝，灯下像面条
  let tear = select(layers[particle.layer].look.y, 0.0, isStuck) * (0.35 + min(particle.age * 1.8, 1.7));
  let coarse = gradientNoise(vec3f(local.x * 3.0, local.y * 1.3, phase + 17.0 + particle.age));
  let fine = gradientNoise(vec3f(local.x * 8.0, local.y * 3.6, phase + 41.0 + particle.age * 1.5));
  let holes = tear * (0.3 + max(coarse + 0.2, 0.0) * 2.4 + max(fine + 0.1, 0.0) * 1.4);
  return 0.9 - dot(p, p) + bumps - holes;
}

// 粘着的只画在面上：面到头了，流痕也到头，不会悬在外面
fn exposedLiquid(sprite: Sprite, isStuck: bool) -> f32 {
  let viewDepth = viewDepthOf(sprite.worldPosition);
  let gap = sceneDepthAt(sprite.position.xy) - viewDepth;
  let isOnSurface = 1.0 - smoothstep(0.04, 0.09, gap);
  return exposedThin(sprite.position.xy, viewDepth) * clearOfLens(viewDepth) * select(1.0, isOnSurface, isStuck);
}

fn shadeLiquid(sprite: Sprite, particle: Particle, footprint: Footprint) -> vec4f {
  let layer = particle.layer;
  let isStuck = particle.contact == CONTACT_STUCK;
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
  // 成片的水是一张薄膜，不是一根根圆的；粘在面上的摊平了，只有边上一圈是弯的
  let film = select(layers[layer].look.y, 0.0, isStuck);
  let curve = select(0.8 * mix(1.0, 0.6, film), 0.4 * smoothstep(0.5, 0.0, height), isStuck);
  let bulge = curve / sqrt(max(height, 0.05));
  let slope = vec2f(gradient.x, gradient.y / slenderness) * bulge;

  let normal = normalize(sprite.axisFront - right * slope.x - sprite.axisUp * slope.y);
  // 边上斜着看，反光强也更不透
  let rim = pow5(1.0 - saturate(dot(normal, sprite.axisFront)));
  let opacity = 1.0 - layers[layer].look.x * (1.0 - rim * mix(1.0, 0.7, film));
  let radiance = shadeLitSurface(sprite, normal, layers[layer].color * opacity, layers[layer].roughness);
  // 单滴的水快门开着的时候一直在走，拖得越长，每处被它挡住的时间越短；成片的水前后相接，不变淡
  let smear = select(mix(inverseSqrt(max(slenderness, 1.0)), 1.0, film), 1.0, isStuck);
  let shown = coverage * smear * exposedLiquid(sprite, isStuck);
  return vec4f(radiance, opacity) * shown;
}
