// 烧红：热从缝里、凹处、铆钉边先透出来，亮的只是缝，不是整块。
#include "plugins/materials/shaders/lib/finish.wgsl"
#include "plugins/materials/shaders/lib/traces.wgsl"

struct Heat {
  color: vec3f,
  // 最亮处的亮度，尼特。
  luminance: f32,
  // 0 冷，1 烧透。
  amount: f32,
}

fn applyHeat(finish: Finish, site: Site, traces: Traces, height: f32, heat: Heat) -> Finish {
  if (heat.amount <= 0.0) {
    return finish;
  }
  let source = site.concave * 0.7 + (1.0 - site.openness) * 0.7 + site.near * 0.35 + (0.5 - height) * 0.5;
  let temperature = saturate(source + (traces.cloud - 0.5) * 0.45 + heat.amount * 1.3 - 0.75) * heat.amount;
  var result = finish;
  // 越热越亮，也越往黄里走。
  let color = mix(heat.color, vec3f(1.0, 0.45, 0.12), temperature * temperature);
  result.emissive += color * heat.luminance * pow(temperature, 3.0);
  // 烧红的铁表面是一层哑光的氧化皮。
  result.roughness = mix(result.roughness, 0.85, temperature * 0.6);
  return result;
}
