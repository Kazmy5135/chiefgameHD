// 脏玻璃：有厚度，水垢长在内侧一面，外面是雨痕和油污。
// interiorAmount = 0 时真透明，后面放真模型；= 1 时不透明，里面的东西是画出来的。
#include "plugins/materials/shaders/layers/grime.wgsl"
#include "plugins/materials/shaders/lib/state.wgsl"

struct MaterialParams {
  // 光穿过 1 厘米以后剩下的颜色。
  transmission: vec3f,
  // 厘米。
  thickness: f32,
  // 自己带多少颜色：0 是清水，看着发黑；0.3 是旧玻璃，微微发浑。
  bodyAmount: f32,
  roughness: f32,
  scaleColor: vec3f,
  scaleRoughness: f32,
  scaleAmount: f32,
  // 水垢线：UV 的 V 坐标（米）和宽度。宽度 0 表示没有。
  scaleLine: f32,
  scaleLineWidth: f32,
  grimeColor: vec3f,
  grimeRoughness: f32,
  grimeAmount: f32,
  runsAmount: f32,
  grungeTile: f32,
  flowTile: f32,
  // 玻璃自己被里面的灯照亮的程度，尼特。
  glowColor: vec3f,
  glowLuminance: f32,
  // 0 整片一样亮；1 只有正对着的中间亮，像里面有一朵火。
  glowFocus: f32,
  // 光有多不匀：0 一片均匀。
  glowRange: f32,
  interiorAmount: f32,
  // 米：里面的东西离玻璃多远。
  interiorDepth: f32,
}
@group(2) @binding(0) var<uniform> material: MaterialParams;
@group(2) @binding(1) var grungeMap: texture_2d<f32>;
@group(2) @binding(2) var flowMap: texture_2d<f32>;

const GLASS_INDEX = 1.5;
const INTERIOR_LAYERS = 4;

// 视线折进玻璃以后，每深入 1 米在 UV 上横移多少米。
fn refractedDrift(view: vec3f) -> vec2f {
  let bent = -view.xy / GLASS_INDEX;
  return bent / sqrt(max(0.1, 1.0 - dot(bent, bent)));
}

fn shiftedSite(site: Site, offset: vec2f) -> Site {
  var result = site;
  result.uv += offset;
  return result;
}

struct Interior {
  color: vec3f,
  // 有东西贴着玻璃的地方 1。
  pressed: f32,
}

// 浑水里几层东西：越深越暗越糊，最近的一层贴在玻璃上。
fn paintedInterior(site: Site, drift: vec2f) -> Interior {
  var color = vec3f(0.0);
  var light = vec3f(1.0);
  var pressed = 0.0;
  for (var layer = 0; layer < INTERIOR_LAYERS; layer++) {
    let depth = material.interiorDepth * (f32(layer) + 0.15) / f32(INTERIOR_LAYERS);
    let texel = sampleAlongUv(grungeMap, shiftedSite(site, drift * depth + f32(layer) * 0.31), material.grungeTile);
    let shape = smoothstep(0.5, 0.8, texel.r);
    if (layer == 0) {
      pressed = shape;
    }
    let body = vec3f(0.30, 0.13, 0.07) * (0.5 + texel.g);
    color += light * shape * body;
    light *= (1.0 - 0.75 * shape) * mix(vec3f(1.0), material.transmission, 0.7);
  }
  return Interior(color + light * material.transmission * 0.35, pressed);
}

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let m = material;
  let site = siteOf(input);
  let view = tangentView(input, site);
  let drift = refractedDrift(view);
  let inner = shiftedSite(site, drift * m.thickness * 0.01);
  let traces = readTraces(site, grungeMap, flowMap, m.grungeTile, m.flowTile);
  let innerGrunge = sampleAlongUv(grungeMap, inner, m.grungeTile);

  // 斜着看、靠近外圈时走的路更长，颜色更深：厚度感主要来自这一圈。
  let path = m.thickness * sqrt(1.0 + 2.0 * dot(drift, drift)) * (1.0 + 1.6 * site.near * site.near);
  let transmitted = pow(max(m.transmission, vec3f(0.001)), vec3f(path));

  // 内侧的水垢：整体一层斑，水位线上最厚，往边上积。
  let level = (inner.uv.y - m.scaleLine + (innerGrunge.r - 0.5) * 0.02) / max(m.scaleLineWidth, 1e-4);
  let line = exp(-level * level) * step(1e-4, m.scaleLineWidth);
  let deposit = m.scaleAmount * (1.0 + 3.0 * site.near) + line * 0.7;
  let crust = coverage(innerGrunge.g, deposit * 0.5, 0.4, m.grungeTile * CLOUD_FEATURE, site);
  let haze = saturate(deposit * (0.3 + 1.4 * innerGrunge.g));
  let scale = saturate(haze + crust * (0.3 + 0.5 * traces.speckle));

  var interior = Interior(transmitted * m.bodyAmount, 0.0);
  if (m.interiorAmount > 0.0) {
    interior = paintedInterior(inner, drift);
    interior.color *= transmitted;
  }

  var finish = bareFinish(interior.color, m.roughness, 0.0);
  let facing = saturate(dot(input.normal, input.viewDirection));
  let focus = mix(1.0, 0.12 + 0.88 * pow(facing, 5.0), m.glowFocus);
  finish.emissive = m.glowColor * m.glowLuminance * glowState(input) * focus * transmitted * (1.0 - 0.6 * scale)
    * (1.0 - 0.75 * interior.pressed) * mix(1.0, 0.5 + 0.7 * traces.blotch, m.glowRange);
  finish = applyCoat(finish, Coat(m.scaleColor * (0.7 + 0.5 * traces.speckle), m.scaleRoughness, 0.0), scale * 0.8, 0.0);
  finish = applyRuns(finish, site, traces, Runs(vec3f(0.75), 0.18, m.runsAmount, m.flowTile));
  finish = applyGrime(finish, site, traces, 0.5, Grime(m.grimeColor, m.grimeRoughness, m.grimeAmount));

  var surface = finishSurface(input, site, finish);
  // 混合只有一个透明度，不能分颜色滤光：透过多少按最透的那个颜色偏多算，染色交给玻璃自己的底色。
  let tint = max(transmitted.r, max(transmitted.g, transmitted.b));
  let clear = mix(dot(transmitted, vec3f(0.2126, 0.7152, 0.0722)), tint, 0.6) * (1.0 - 0.85 * scale);
  surface.opacity = mix(1.0 - 0.94 * clear, 1.0, m.interiorAmount);
  return surface;
}
