// 脏污：凹处和铆钉周围积的黑垢或机油，朝天的面落的灰，竖面往下淌的水渍。
#include "plugins/materials/shaders/lib/finish.wgsl"
#include "plugins/materials/shaders/lib/traces.wgsl"

// 积在凹处的东西：煤垢粗糙，机油光滑，只差一个粗糙度。
struct Grime {
  color: vec3f,
  roughness: f32,
  amount: f32,
}

fn applyGrime(finish: Finish, site: Site, traces: Traces, height: f32, grime: Grime) -> Finish {
  let trapped = (1.0 - site.openness) * 1.1 + site.concave * 1.2 + site.near * 1.1;
  let low = 0.35 * (1.0 - smoothstep(0.1, 0.5, height));
  let film = 0.12 * traces.blotch;
  let weight = saturate(grime.amount * (trapped + low + film) * (0.55 + 0.9 * traces.cloud));
  return applyCoat(finish, Coat(grime.color, grime.roughness, 0.0), weight * 0.92, 0.3);
}

fn applyDust(finish: Finish, site: Site, traces: Traces, color: vec3f, amount: f32) -> Finish {
  let settles = smoothstep(0.35, 0.95, facingUp(site) + (traces.cloud - 0.5) * 0.3);
  let undisturbed = (1.0 - site.part) * (1.0 - 0.8 * site.convex) * (0.5 + 0.5 * traces.blotch);
  let weight = saturate(amount * settles * undisturbed);
  return applyCoat(finish, Coat(color, 0.95, 0.0), weight, 0.4);
}

struct Runs {
  // 乘在底色上：小于 1 是冲刷发暗，大于 1 是留下的水碱。
  tint: vec3f,
  // 流过的地方粗糙度变多少，可正可负。
  roughness: f32,
  amount: f32,
  tile: f32,
}

fn applyRuns(finish: Finish, site: Site, traces: Traces, runs: Runs) -> Finish {
  let wash = coverage(traces.runs, clustered(traces, runs.amount), 0.3, runs.tile * RUN_FEATURE, site) * steepness(site);
  // 水干了，边沿留一圈白印子。
  let tideLine = 4.0 * wash * (1.0 - wash) * smoothstep(0.35, 0.8, traces.blotch);
  var result = finish;
  let streaked = wash * (0.6 + 0.4 * traces.fineRuns);
  result.albedo *= mix(vec3f(1.0), runs.tint, streaked);
  result.albedo = mix(result.albedo, vec3f(0.32, 0.29, 0.24), tideLine * 0.1);
  result.roughness += runs.roughness * streaked + 0.1 * tideLine;
  return result;
}
