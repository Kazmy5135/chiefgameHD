#include "engine/shaders/frame.wgsl"
#include "engine/shaders/noise.wgsl"
#include "engine/shaders/sky.wgsl"
@group(1) @binding(0) var background: texture_2d<f32>;
@group(1) @binding(1) var sceneDepth: texture_depth_2d;
@group(1) @binding(2) var hzb: texture_2d<f32>;
struct Varying { @builtin(position) clip: vec4f, @location(0) world: vec3f }
struct Output { @location(0) color: vec4f, @location(1) motion: vec2f }
@vertex fn vertexMain(@builtin(vertex_index) i: u32) -> Varying {
  let corner = array(vec2f(-1,-1), vec2f(1,-1), vec2f(1,1), vec2f(-1,-1), vec2f(1,1), vec2f(-1,1))[i];
  var out: Varying;
  out.world = vec3f(corner.x * 200.0, 0.02, corner.y * 200.0);
  out.clip = frame.viewProjection * vec4f(out.world, 1.0);
  return out;
}
@fragment fn fragmentMain(in: Varying) -> Output {
  let slope = fbmWithSlope(vec3f(in.world.xz * 1.5, frame.time * 0.3), 3u).xy * 0.03;
  let normal = normalize(vec3f(-slope.x, 1.0, -slope.y));
  let view = normalize(frame.cameraPosition - in.world);
  let r = reflect(-view, normal);
  var color = skyGradient(r) * frame.exposure;
  for (var i = 1u; i < 160u; i++) {
    let p = in.world + r * f32(i) * f32(i) * 0.003;
    let c = frame.viewProjection * vec4f(p, 1.0);
    let uv = uvFromClip(c.xy / c.w);
    if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { break; }
    let d = textureLoad(hzb, vec2u(uv * vec2f(textureDimensions(hzb))), 0).r;
    if (d > c.z / c.w && viewDepthFromDepth(d) > c.w - 1.5) { color = textureSampleLevel(background, linearClamp, uv, 0.0).rgb; break; }
  }
  let depthBelow = viewDepthFromDepth(textureLoad(sceneDepth, vec2u(in.clip.xy), 0)) - in.clip.w;
  let fresnel = 0.02 + 0.98 * pow(1.0 - saturate(dot(view, normal)), 5.0);
  let below = mix(textureLoad(background, vec2u(in.clip.xy), 0).rgb, vec3f(0.01, 0.009, 0.005), saturate(depthBelow));
  let now = frame.stableViewProjection * vec4f(in.world, 1.0);
  let before = frame.previousViewProjection * vec4f(in.world, 1.0);
  return Output(vec4f(mix(below, color, fresnel), 1.0), uvFromClip(now.xy / now.w) - uvFromClip(before.xy / before.w));
}
