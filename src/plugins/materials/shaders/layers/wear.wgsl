// 磨损：凸边和高点先磨亮，手常摸的地方最亮，亮处看得见细划痕。
#include "plugins/materials/shaders/lib/finish.wgsl"
#include "plugins/materials/shaders/lib/traces.wgsl"

struct Wear {
  // 磨到底露出来的样子。
  color: vec3f,
  roughness: f32,
  metallic: f32,
  // 边角磨掉多少，0–1。
  amount: f32,
}

fn applyWear(finish: Finish, site: Site, traces: Traces, height: f32, wear: Wear) -> Finish {
  let ragged = (traces.cloud - 0.5) * 0.5 + (height - 0.5) * 0.7;
  let edges = smoothstep(0.3, 0.75, site.convex + ragged) * smoothstep(0.02, 0.2, site.convex);
  let handled = smoothstep(0.15, 0.85, site.part + ragged * 0.5) * smoothstep(0.0, 0.1, site.part);
  let scuffed = traces.scratches * (0.25 + 0.75 * max(edges, handled));
  let weight = saturate(wear.amount * max(edges, scuffed) + handled * 0.9);
  // 手摸亮的比磕碰亮的更光滑。
  let polish = Coat(wear.color, wear.roughness * mix(1.0, 0.7, handled) + scuffed * 0.12, wear.metallic);
  var result = applyCoat(finish, polish, weight, 0.35 * handled);
  result.cavity = mix(result.cavity, 1.0, weight * 0.5);
  return result;
}
