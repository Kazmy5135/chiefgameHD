// check: SHADOW_SAMPLES=4u
// 煤块、锈渣：带棱角的不透明碎块，热的时候裂缝里透红光。
#include "engine/shaders/noise.wgsl"
#include "plugins/vfx/shaders/lib/blackbody.wgsl"
#include "plugins/vfx/shaders/lib/lit_surface.wgsl"

// 正面的鼓起，0–1；0 以下在轮廓外
fn chunkHeight(local: vec2f, seed: f32) -> f32 {
  let facets = abs(gradientNoise(vec3f(local * 1.3, seed))) * 0.9 + abs(gradientNoise(vec3f(local * 3.1, seed + 9.0))) * 0.35;
  return 0.8 - dot(local, local) * 0.95 - facets * 0.6;
}

fn shadeChunk(sprite: Sprite, particle: Particle, footprint: Footprint) -> vec4f {
  let layer = particle.layer;
  let seed = f32(particle.seed & 1023u) * 0.37;
  let e = 0.08;
  let height = chunkHeight(sprite.local, seed);
  let gradient = vec2f(
    chunkHeight(sprite.local + vec2f(e, 0.0), seed) - height,
    chunkHeight(sprite.local + vec2f(0.0, e), seed) - height,
  ) / e;
  let heightPerPixel = abs(dot(gradient, footprint.dx)) + abs(dot(gradient, footprint.dy));
  let coverage = saturate(height / max(heightPerPixel, 1e-3)) * saturate(sprite.curves.y);
  let right = cross(sprite.axisUp, sprite.axisFront);
  let normal = normalize(sprite.axisFront * 0.8 - right * gradient.x - sprite.axisUp * gradient.y);
  var radiance = shadeLitSurface(sprite, normal, layers[layer].color, layers[layer].roughness);

  let hottest = layers[layer].temperature;
  let temperature = hottest * sprite.curves.z;
  if (layers[layer].strength > 0.0 && temperature > 700.0) {
    let seam = abs(gradientNoise(vec3f(sprite.local * 2.2, seed + 31.0)));
    let crack = smoothstep(0.13, 0.0, seam) + 0.02;
    radiance += blackbodyColor(temperature) * blackbodyBrightness(temperature, hottest) * layers[layer].strength * crack
      * frame.exposure;
  }
  let viewDepth = viewDepthOf(sprite.worldPosition);
  let shown = coverage * exposedThin(sprite.position.xy, viewDepth) * clearOfLens(viewDepth);
  return vec4f(radiance * shown, shown);
}
