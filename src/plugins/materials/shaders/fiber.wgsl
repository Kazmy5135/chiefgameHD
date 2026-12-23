// 绳索：U 是长度除以周长，V 绕一圈 0–1。股沟发黑，磨损处起毛发白，有的一段浸了焦油。
#include "plugins/materials/shaders/layers/grime.wgsl"

struct MaterialParams {
  baseColor: vec3f,
  roughness: f32,
  frayedColor: vec3f,
  tarColor: vec3f,
  tarRoughness: f32,
  tarAmount: f32,
  toneRange: f32,
  reliefStrength: f32,
  cavityDepth: f32,
  fuzz: f32,
  grungeTile: f32,
  flowTile: f32,
  grimeColor: vec3f,
  grimeAmount: f32,
}
@group(2) @binding(0) var<uniform> material: MaterialParams;
@group(2) @binding(1) var reliefMap: texture_2d<f32>;
@group(2) @binding(2) var grungeMap: texture_2d<f32>;
@group(2) @binding(3) var flowMap: texture_2d<f32>;

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let m = material;
  var site = siteOf(input);
  let frayed = site.part;
  let soaked = site.near;
  site.part = 0.0;
  site.near = 0.0;
  let traces = readTraces(site, grungeMap, flowMap, m.grungeTile, m.flowTile);
  // 绳子的 UV 已经按圈数归一，贴图正好一圈一张。
  let relief = sampleRelief(reliefMap, site, 1.0);

  var albedo = m.baseColor * mottleTone(traces, m.toneRange) * (0.55 + 0.6 * relief.height);
  albedo = mix(albedo, m.frayedColor, saturate(frayed * 0.7 + smoothstep(0.8, 1.0, relief.height) * 0.25));
  var finish = bareFinish(albedo, m.roughness, 0.0);
  finish = applyRelief(finish, relief, m.reliefStrength, m.cavityDepth);
  finish = applyGrime(finish, site, traces, relief.height, Grime(m.grimeColor, 0.95, m.grimeAmount));

  let tar = saturate(coverage(traces.blotch, m.tarAmount, 0.15, m.grungeTile * 0.1, site) + soaked);
  finish = applyCoat(finish, Coat(m.tarColor, m.tarRoughness + 0.3 * traces.cloud, 0.0), tar * 0.9, 0.25);
  return withShading(finishSurface(input, site, finish), SHADING_CLOTH, m.fuzz * (1.0 - tar) * (0.6 + 0.4 * frayed));
}
