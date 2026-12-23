// 人的皮肤：毛孔、颧骨和指节的血色、胡茬。胡茬浓度由模型的「部位」给，深浅起伏在这里现做。
// check: BAKED=false
// check: BAKED=true
#include "plugins/materials/shaders/layers/grime.wgsl"

struct MaterialParams {
  baseColor: vec3f,
  roughness: f32,
  // 皱褶里透出来的血色。
  deepColor: vec3f,
  deepAmount: f32,
  flushColor: vec3f,
  flushAmount: f32,
  stubbleColor: vec3f,
  stubbleAmount: f32,
  // 冒出来的茬让深浅起伏多少。
  stubbleGrain: f32,
  // 胡茬贴图一张多少米：一根的粗细跟着它变。
  stubbleTile: f32,
  toneRange: f32,
  roughnessRange: f32,
  reliefTile: f32,
  reliefStrength: f32,
  cavityDepth: f32,
  grungeTile: f32,
  flowTile: f32,
  translucency: f32,
  grimeColor: vec3f,
  grimeRoughness: f32,
  grimeAmount: f32,
}
@group(2) @binding(0) var<uniform> material: MaterialParams;
@group(2) @binding(1) var reliefMap: texture_2d<f32>;
@group(2) @binding(2) var grungeMap: texture_2d<f32>;
@group(2) @binding(3) var flowMap: texture_2d<f32>;

// 贴图里毛根占的比例：远处看不清一根根时，换成同样深浅的一片青。
const STUBBLE_FEATURE = 0.012;

fn stubbleAt(site: Site, density: f32) -> f32 {
  if (density <= 0.0) {
    return 0.0;
  }
  let speckle = sampleSolid(grungeMap, site, material.stubbleTile).b;
  let hairs = coverage(speckle, 0.5, 0.25, material.stubbleTile * STUBBLE_FEATURE, site);
  // 看见的是埋在皮下的毛根：整片发青，由浅入深没有边；冒出来的茬只让深浅轻轻起伏。
  let grain = 1.0 + material.stubbleGrain * (2.0 * hairs - 1.0);
  return saturate(material.stubbleAmount * density * grain);
}

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let m = material;
  var site = siteOf(input);
  let density = site.part;
  let flush = m.flushAmount * site.near;
  site.part = 0.0;
  site.near = 0.0;
  let traces = readTraces(site, grungeMap, flowMap, m.grungeTile, m.flowTile);
  let relief = sampleRelief(reliefMap, site, m.reliefTile);

  var albedo = m.baseColor * mottleTone(traces, m.toneRange);
  let shaded = m.deepAmount * saturate(0.8 * site.concave + 0.9 * (1.0 - site.openness));
  albedo = mix(albedo, m.deepColor, shaded);
  albedo = mix(albedo, m.flushColor, flush * (0.75 + 0.5 * traces.cloud));
  let stubble = stubbleAt(site, density);
  albedo = mix(albedo, m.stubbleColor, stubble);

  var finish = bareFinish(albedo, m.roughness + mottleRoughness(traces, m.roughnessRange) + 0.12 * stubble, 0.0);
  finish = applyRelief(finish, relief, m.reliefStrength, m.cavityDepth);
  finish = applyGrime(finish, site, traces, relief.height, Grime(m.grimeColor, m.grimeRoughness, m.grimeAmount));
  return withShading(finishSurface(input, site, finish), SHADING_SUBSURFACE, m.translucency * (1.0 - 0.6 * stubble));
}
