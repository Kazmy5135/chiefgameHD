// 琥珀竖瞳：外面一层湿角膜，虹膜陷在里面，转动时有视差。
// UV 从正前方投影：(0.5, 0.5) 是瞳孔中心，半径 0.5 是虹膜外沿。
#include "engine/shaders/frame.wgsl"
#include "plugins/materials/shaders/lib/finish.wgsl"

struct MaterialParams {
  irisColor: vec3f,
  // 靠近瞳孔的亮环。
  innerColor: vec3f,
  rimColor: vec3f,
  scleraColor: vec3f,
  // 虹膜陷进去多深，以虹膜直径为 1。
  irisDepth: f32,
  // 瞳孔最宽处占虹膜直径多少。
  pupilWidth: f32,
  pupilHeight: f32,
  roughness: f32,
  glowLuminance: f32,
  // 呼吸一样的明暗：幅度 0–1，周期秒。
  pulseAmount: f32,
  pulsePeriod: f32,
}
@group(2) @binding(0) var<uniform> material: MaterialParams;
@group(2) @binding(1) var grungeMap: texture_2d<f32>;
@group(2) @binding(2) var flowMap: texture_2d<f32>;

const FIBRE_REPEATS = 3.0;

// 放射状的虹膜纤维：把流痕贴图绕圈铺。角度在背后跳变，所以梯度单独给。
fn irisFibres(offset: vec2f, radius: f32, width: f32) -> f32 {
  let angle = atan2(offset.y, offset.x) / 6.2832;
  let gradient = vec2f(FIBRE_REPEATS * width / max(radius, 0.05) / 6.2832, 0.0);
  let around = vec2f(angle * FIBRE_REPEATS, radius * 0.35);
  return textureSampleGrad(flowMap, anisotropicRepeat, around, gradient, vec2f(0.0, width * 0.35)).g;
}

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let m = material;
  let site = siteOf(input);
  let view = tangentView(input, site);
  let surfaceOffset = site.uv - 0.5;
  let pixel = max(length(site.uvDx), length(site.uvDy));

  // 角膜把视线往里折，虹膜在下面 irisDepth 处。边沿处角膜贴回虹膜。
  let bent = view.xy / 1.38;
  let dome = saturate(1.0 - 4.0 * dot(surfaceOffset, surfaceOffset));
  let offset = surfaceOffset - bent / sqrt(max(0.2, 1.0 - dot(bent, bent))) * m.irisDepth * dome;
  let radius = length(offset) * 2.0;

  let fibres = irisFibres(offset, radius, pixel);
  let inside = 1.0 - smoothstep(0.94, 1.04, radius);
  let rim = smoothstep(0.62, 1.0, radius);
  let inner = 1.0 - smoothstep(0.1, 0.65, radius + (fibres - 0.5) * 0.25);

  let along = saturate(1.0 - pow(abs(offset.y) * 2.0 / m.pupilHeight, 2.0));
  let halfWidth = m.pupilWidth * 0.5 * along;
  let edge = max(0.015, pixel * 1.5);
  let pupil = smoothstep(halfWidth + edge, halfWidth - edge, abs(offset.x)) * step(0.001, along);

  var iris = mix(m.irisColor, m.innerColor, inner) * (0.45 + 1.1 * fibres);
  iris = mix(iris, m.rimColor, rim * 0.9) * (1.0 - 0.97 * pupil);
  let grunge = sampleSolid(grungeMap, site, 0.2);
  let sclera = m.scleraColor * (0.6 + 0.8 * grunge.g);

  let pulse = 1.0 - m.pulseAmount * (0.5 + 0.5 * sin(frame.time / m.pulsePeriod * 6.2832));
  let lit = inside * (1.0 - pupil) * (1.0 - 0.85 * rim) * (0.35 + 0.65 * inner) * (0.5 + fibres);

  var finish = bareFinish(mix(sclera, iris, inside), m.roughness + 0.08 * grunge.r * (1.0 - inside), 0.0);
  finish.emissive = mix(m.irisColor, m.innerColor, inner) * m.glowLuminance * lit * pulse;
  return finishSurface(input, site, finish);
}
