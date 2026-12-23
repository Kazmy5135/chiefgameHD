// 把降分辨率的光纹反光加进画面：取周围四格，深度差得远的不要，轮廓边上不会漏光。
// check: BOUNCE_STEP=2
#include "engine/shaders/fullscreen.wgsl"
#include "engine/shaders/gbuffer.wgsl"
#include "plugins/water-rain/shaders/water/bounce_scale.wgsl"

@group(1) @binding(0) var bounceLight: texture_2d<f32>;

@fragment
fn fragmentMain(in: FullscreenVertex) -> @location(0) vec4f {
  let pixel = vec2u(in.position.xy);
  let depth = textureLoad(gDepth, pixel, 0);
  if (depth == 0.0) {
    discard;
  }
  let viewDepth = viewDepthFromDepth(depth);
  let last = vec2i(textureDimensions(bounceLight)) - 1;
  let place = in.position.xy / f32(BOUNCE_STEP) - 0.5;
  let base = vec2i(floor(place));
  let t = fract(place);
  var light = vec3f(0.0);
  var total = 1e-4;
  for (var i = 0; i < 4; i++) {
    let corner = vec2i(i & 1, i >> 1);
    let texel = textureLoad(bounceLight, clamp(base + corner, vec2i(0), last), 0);
    let bilinear = mix(1.0 - t, t, vec2f(corner));
    let mismatch = abs(texel.a - viewDepth) / (0.02 * viewDepth);
    let weight = bilinear.x * bilinear.y * exp(-mismatch * mismatch);
    light += texel.rgb * weight;
    total += weight;
  }
  return vec4f(light / total * bounceTint(textureLoad(gAlbedo, pixel, 0).rgb), 0.0);
}
