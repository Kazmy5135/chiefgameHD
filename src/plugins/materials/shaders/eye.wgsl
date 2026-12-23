// 琥珀竖瞳：外面一层湿角膜，虹膜陷在里面，转动时有视差。
// UV 从正前方投影：(0.5, 0.5) 是瞳孔中心，半径 0.5 是虹膜外沿。
#include "engine/shaders/frame.wgsl"
#include "plugins/materials/shaders/lib/finish.wgsl"
#include "plugins/materials/shaders/lib/state.wgsl"

struct MaterialParams {
  irisColor: vec3f,
  // 靠近瞳孔的亮环。
  innerColor: vec3f,
  rimColor: vec3f,
  scleraColor: vec3f,
  // 眼白越往眼角越红，血丝从眼角爬过来。
  flushColor: vec3f,
  flushAmount: f32,
  // 离瞳孔多远红透，以虹膜半径为 1。虹膜占得越大，这个数越小。
  flushReach: f32,
  veinColor: vec3f,
  veinAmount: f32,
  // 虹膜陷进去多深，以虹膜直径为 1。
  irisDepth: f32,
  // 瞳孔最宽处占虹膜直径多少。
  pupilWidth: f32,
  pupilHeight: f32,
  // 0 竖缝，1 正圆（直径就是 pupilWidth），中间是椭圆。
  pupilRound: f32,
  // 角膜鼓起多少，边沿的坡度。平一点的眼珠也接得住高光。
  corneaBulge: f32,
  roughness: f32,
  glowLuminance: f32,
  // 呼吸一样的明暗：幅度 0–1，周期秒。
  pulseAmount: f32,
  pulsePeriod: f32,
}
@group(2) @binding(0) var<uniform> material: MaterialParams;
@group(2) @binding(1) var grungeMap: texture_2d<f32>;
@group(2) @binding(2) var flowMap: texture_2d<f32>;
@group(2) @binding(3) var vesselMap: texture_2d<f32>;

const FIBRE_REPEATS = 3.0;
const VEIN_REPEATS = 2.0;

// 把贴图绕着瞳孔铺：U 转圈，V 朝外。角度在背后跳变，所以梯度单独给。
fn sampleAround(map: texture_2d<f32>, offset: vec2f, repeats: f32, outward: f32, width: f32) -> vec4f {
  let radius = length(offset) * 2.0;
  let gradient = vec2f(repeats * width * 2.0 / max(radius, 0.05) / 6.2832, 0.0);
  let around = vec2f(atan2(offset.y, offset.x) / 6.2832 * repeats, radius * outward);
  return textureSampleGrad(map, anisotropicRepeat, around, gradient, vec2f(0.0, width * 2.0 * outward));
}

// 湿润的眼白：发黄的底，远离虹膜渐渐充血，血丝越靠眼角越密。
fn scleraAt(offset: vec2f, stain: f32, width: f32) -> vec3f {
  let m = material;
  let toCorner = smoothstep(1.0, m.flushReach, length(offset) * 2.0);
  let vessels = sampleAround(vesselMap, offset, VEIN_REPEATS, 0.3, width);
  let veins = saturate(m.veinAmount * ((vessels.b + 0.4 * vessels.g * toCorner) * (0.6 + 1.4 * toCorner)));
  var color = m.scleraColor * (0.8 + 0.4 * stain);
  color = mix(color, m.flushColor, m.flushAmount * saturate(toCorner + 0.3 * (stain - 0.5)));
  return mix(color, m.veinColor, veins);
}

// 离瞳孔边沿多远，里面是负数。竖缝两头收尖，圆瞳就是圆。
fn outsidePupil(offset: vec2f, halfWidth: f32) -> f32 {
  let along = 1.0 - pow(abs(offset.y) * 2.0 / material.pupilHeight, 2.0);
  let slit = select(abs(offset.x) - halfWidth * along, 1.0, along <= 0.0);
  return mix(slit, length(offset) - halfWidth, material.pupilRound);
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

  let fibres = sampleAround(flowMap, offset, FIBRE_REPEATS, 0.35, pixel).g;
  let inside = 1.0 - smoothstep(0.94, 1.04, radius);
  let rim = smoothstep(0.62, 1.0, radius);
  let inner = 1.0 - smoothstep(0.1, 0.65, radius + (fibres - 0.5) * 0.25);

  let edge = max(0.015, pixel * 1.5);
  let pupil = 1.0 - smoothstep(-edge, edge, outsidePupil(offset, pupilState(input, m.pupilWidth) * 0.5));

  var iris = mix(m.irisColor, m.innerColor, inner) * (0.7 + 0.6 * fibres);
  iris = mix(iris, m.rimColor, rim * 0.9) * (1.0 - 0.97 * pupil);
  let grunge = sampleSolid(grungeMap, site, 0.2);
  let sclera = scleraAt(surfaceOffset, grunge.g, pixel);

  let pulse = 1.0 - m.pulseAmount * (0.5 + 0.5 * sin(frame.time / m.pulsePeriod * 6.2832));
  let lit = inside * (1.0 - pupil) * (1.0 - 0.85 * rim) * (0.35 + 0.65 * inner) * (0.5 + fibres);

  var finish = bareFinish(mix(sclera, iris, inside), m.roughness + 0.08 * grunge.r * (1.0 - inside), 0.0);
  // 泪膜让眼白不是死平的。
  let film = (grunge.rg - 0.5) * 0.12 * (1.0 - inside);
  finish.bend -= bendFromUv(site, surfaceOffset * 2.0 * m.corneaBulge * (1.0 - smoothstep(0.95, 1.35, length(surfaceOffset) * 2.0)) + film);
  finish.emissive = mix(m.irisColor, m.innerColor, inner) * m.glowLuminance * glowState(input) * lit * pulse;
  return finishSurface(input, site, finish);
}
