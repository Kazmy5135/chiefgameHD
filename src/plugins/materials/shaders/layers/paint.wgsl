// 盖在金属外面的一层皮：旧漆、搪瓷、铜的暗色氧化皮。边角先崩，崩口一圈发暗。
#include "plugins/materials/shaders/lib/finish.wgsl"
#include "plugins/materials/shaders/lib/traces.wgsl"

struct Paint {
  color: vec3f,
  roughness: f32,
  metallic: f32,
  // 边界多软：0.01 是一片片崩掉的漆，0.3 是慢慢晕开的氧化皮。
  edge: f32,
  // 平坦处还剩多少，0–1。
  amount: f32,
  tile: f32,
}

fn applyPaint(finish: Finish, site: Site, traces: Traces, paint: Paint) -> Finish {
  let kept = paint.amount * (1.0 - 0.85 * site.convex) * (1.0 - 0.5 * site.near);
  let feature = paint.tile * CHIP_FEATURE;
  let brittle = 1.0 - smoothstep(0.03, 0.2, paint.edge);
  let signal = mix(0.5 * (traces.blotch + traces.cloud), traces.chips, brittle);
  let weight = coverage(signal, kept, paint.edge, feature, site);
  let lifted = coverage(signal, min(1.0, kept * 1.08), paint.edge, feature, site);
  let rim = saturate(lifted - weight) * brittle;

  var result = finish;
  result.albedo *= 1.0 - 0.55 * rim;
  let faded = paint.color * mottleTone(traces, 0.5);
  let roughness = paint.roughness + mottleRoughness(traces, 0.25);
  return applyCoat(result, Coat(faded, roughness, paint.metallic), weight, 0.6 * brittle);
}
