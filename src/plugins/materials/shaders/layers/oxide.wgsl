// 锈和铜绿：从凹处、铆钉边、挡雨的缝里长出来，下面拖着锈水。
#include "plugins/materials/shaders/lib/finish.wgsl"
#include "plugins/materials/shaders/lib/traces.wgsl"

struct Oxide {
  // 厚处的硬壳色和薄处的浮色。
  crust: vec3f,
  bloom: vec3f,
  // 平坦处的覆盖率；凹处会多几倍，磨到的地方没有。
  amount: f32,
  // 锈水流痕的覆盖率。
  runs: f32,
  // 贴图一张多少米，用来判断远近。
  tile: f32,
}

fn applyOxide(finish: Finish, site: Site, traces: Traces, height: f32, oxide: Oxide) -> Finish {
  let shelter = 1.0 + 4.0 * site.concave + 2.5 * site.near + 1.5 * (1.0 - site.openness);
  let rubbed = (1.0 - 0.8 * site.part) * (1.0 - 0.6 * site.convex);
  let share = min(0.92, oxide.amount * shelter * rubbed);
  let signal = saturate(traces.cloud + (0.5 - height) * 0.3);
  let bloom = coverage(signal, share, 0.12, oxide.tile * CLOUD_FEATURE, site);
  let crust = coverage(signal, share * 0.45, 0.06, oxide.tile * CLOUD_FEATURE, site);

  // 锈水：只染色，不盖住底下的质地。
  let drip = coverage(traces.runs, oxide.runs * (1.0 + 2.0 * site.near), 0.2, oxide.tile * RUN_FEATURE, site)
    * steepness(site) * (0.45 + 0.55 * traces.blotch);
  var result = finish;
  result.albedo = mix(result.albedo, oxide.bloom * (0.55 + 0.45 * traces.fineRuns), drip * 0.65);
  result.roughness = mix(result.roughness, 0.82, drip * 0.6);
  result.metallic *= 1.0 - 0.6 * drip;

  let powder = Coat(oxide.bloom * (0.65 + 0.7 * traces.speckle), 0.88, 0.0);
  let shell = Coat(oxide.crust * (0.7 + 0.6 * traces.speckle), 0.8, 0.1);
  result = applyCoat(result, powder, bloom * 0.9, 0.0);
  return applyCoat(result, shell, crust * 0.9, 0.0);
}
