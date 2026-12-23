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
  // 接缝和铆钉底下多淌出来的覆盖率，已经乘过那里有没有渗水。
  seep: f32,
  // 0 是成片长在开阔处，1 是只贴着边角和缝长细细一道，斑的大小就跟着物件走。
  cling: f32,
  // 边界多软：0.03 是一块锈一块铁，界线分明；0.25 是慢慢晕开。
  edge: f32,
  // 多薄：0 是结成壳的锈，1 只是染上锈色，底下的铁还在反光、也不吸水。
  thin: f32,
  // 贴图一张多少米，用来判断远近。
  tile: f32,
}

fn applyOxide(finish: Finish, site: Site, traces: Traces, height: f32, oxide: Oxide) -> Finish {
  let open = 1.0 - 0.95 * oxide.cling;
  let shelter = open + 4.0 * site.concave + 2.5 * site.near + 2.0 * site.convex + 1.5 * (1.0 - site.openness);
  let rubbed = 1.0 - 0.8 * site.part;
  // 渗水的地方不只淌细痕，也成片地长。
  let fed = 1.2 * oxide.seep * traces.blotch;
  let share = min(0.92, oxide.amount * shelter * rubbed + fed);
  let cling = oxide.cling * (1.0 - saturate(4.0 * fed));
  // 大斑驳定在哪片长，云状噪声定边界。棱上也长：磨亮在后面一层，会把正中磨掉，只剩两侧一圈。
  // 边界越分明，锈片越整：只跟着大斑驳走。
  let ragged = mix(0.3, 0.7, smoothstep(0.0, 0.25, oxide.edge));
  let broad = 0.5 + (traces.blotch - 0.5) * (1.4 - ragged) + (traces.cloud - 0.5) * ragged;
  let narrow = 0.5 + (traces.crumbs - 0.5) * 0.9 + (traces.blotch - 0.5) * 0.4;
  let signal = saturate(mix(broad, narrow, cling) + (0.5 - height) * 0.1);
  let feature = oxide.tile * CLOUD_FEATURE * mix(1.0, FINE_SCALE, cling);
  let bloom = coverage(signal, share, oxide.edge, feature, site);
  let crust = coverage(signal, share * 0.45, 0.14, feature, site);

  // 锈水：只染色，不盖住底下的质地。
  let wept = clustered(traces, oxide.runs * (1.0 + 3.0 * site.near) + 0.4 * oxide.seep);
  let drip = coverage(traces.runs, wept, 0.3, oxide.tile * RUN_FEATURE, site) * steepness(site);
  var result = finish;
  result.albedo = mix(result.albedo, oxide.bloom * (0.55 + 0.45 * traces.fineRuns), drip * 0.65);
  result.roughness = mix(result.roughness, 0.82, drip * 0.6);
  result.metallic *= 1.0 - 0.6 * drip;

  let powder = Coat(
    oxide.bloom * (0.65 + 0.7 * traces.speckle),
    mix(0.88, result.roughness + 0.08, oxide.thin),
    mix(0.0, result.metallic * 0.85, oxide.thin),
  );
  let shell = Coat(oxide.crust * (0.7 + 0.6 * traces.speckle), 0.8, 0.1);
  result = applyCoat(result, powder, bloom * 0.9, 0.0);
  return applyCoat(result, shell, crust * 0.9 * (1.0 - oxide.thin), 0.0);
}
