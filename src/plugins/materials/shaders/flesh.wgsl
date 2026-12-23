// 湿肉和皮：肌理的高处是白筋或水泡，低处积血；薄的地方透光，一直在很轻地抽动。
// check: BAKED=false
// check: BAKED=true
#include "engine/shaders/frame.wgsl"
#include "plugins/materials/shaders/layers/grime.wgsl"
#include "plugins/materials/shaders/lib/state.wgsl"

struct MaterialParams {
  baseColor: vec3f,
  roughness: f32,
  // 肌理低处：血色、皱褶里的脏。
  deepColor: vec3f,
  deepAmount: f32,
  // 肌理高过 raisedLevel 的部分：白筋或水泡。
  raisedColor: vec3f,
  raisedLevel: f32,
  raisedAmount: f32,
  raisedRoughness: f32,
  // 关节、伤口发红。
  flushColor: vec3f,
  flushAmount: f32,
  // 翘起来的干皮。
  peelColor: vec3f,
  peelAmount: f32,
  toneRange: f32,
  roughnessRange: f32,
  reliefTile: f32,
  reliefStrength: f32,
  cavityDepth: f32,
  grungeTile: f32,
  flowTile: f32,
  translucency: f32,
  // 抽动：幅度是坡度，周期是秒。
  twitchStrength: f32,
  twitchPeriod: f32,
  // 里面透出来的光，薄处最亮。正对着看是芯的颜色，往边上皮越厚越偏 glowRimColor。
  glowColor: vec3f,
  glowLuminance: f32,
  glowRimColor: vec3f,
  // 0 整块一样亮，1 只有芯亮。
  glowFocus: f32,
  // 薄皮底下的血管网。
  vesselColor: vec3f,
  vesselAmount: f32,
  vesselTile: f32,
}
@group(2) @binding(0) var<uniform> material: MaterialParams;
@group(2) @binding(1) var reliefMap: texture_2d<f32>;
@group(2) @binding(2) var grungeMap: texture_2d<f32>;
@group(2) @binding(3) var flowMap: texture_2d<f32>;
@group(2) @binding(4) var vesselMap: texture_2d<f32>;

// 几道错开的波在皮下跑，大部分时间静着，隔一阵抽一下。
fn twitch(site: Site, traces: Traces, strength: f32, period: f32) -> vec3f {
  let phase = frame.time / period + traces.blotch * 1.7;
  let pulse = pow(0.5 + 0.5 * sin(phase * 6.2832), 6.0);
  let travel = phase * 6.2832 * 2.0;
  let wave = vec2f(
    sin(site.uv.x * 95.0 + site.uv.y * 30.0 + travel),
    sin(site.uv.y * 80.0 - site.uv.x * 25.0 + travel * 0.8),
  );
  return bendFromUv(site, wave) * strength * (0.25 + pulse);
}

// 血管有多明显：清楚的粗筋、细一点的毛细血管、再加一圈晕开的影子。
fn vesselsAt(site: Site) -> f32 {
  if (material.vesselAmount <= 0.0) {
    return 0.0;
  }
  let map = sampleSolid(vesselMap, site, material.vesselTile);
  return saturate(material.vesselAmount * (0.75 * map.r + 0.25 * map.g + 0.3 * map.a));
}

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let m = material;
  let site = siteOf(input);
  let traces = readTraces(site, grungeMap, flowMap, m.grungeTile, m.flowTile);
  let relief = sampleRelief(reliefMap, site, m.reliefTile);

  let deep = m.deepAmount * (1.0 - smoothstep(0.1, 0.45, relief.height));
  let raised = m.raisedAmount * smoothstep(m.raisedLevel - 0.1, 1.0, relief.height) * (0.6 + 0.6 * traces.cloud);
  let flush = m.flushAmount * saturate(site.near * 1.1 + site.concave * 0.4 + (traces.blotch - 0.6) * 0.5);

  var albedo = m.baseColor * mottleTone(traces, m.toneRange);
  albedo = mix(albedo, m.flushColor, flush * 0.8);
  // 深窝和缝里的肉见不着光，积着血，颜色往深处走。
  let sunken = m.deepAmount * (0.5 * site.concave + 1.3 * (1.0 - site.openness));
  albedo = mix(albedo, m.deepColor, saturate(deep + sunken));
  let vessels = vesselsAt(site);
  albedo = mix(albedo, m.vesselColor, vessels);
  var finish = bareFinish(albedo, m.roughness + mottleRoughness(traces, m.roughnessRange), 0.0);
  finish = applyRelief(finish, relief, m.reliefStrength, m.cavityDepth);
  finish = applyCoat(finish, Coat(m.raisedColor, m.raisedRoughness, 0.0), saturate(raised), 0.0);

  let peelShare = m.peelAmount * (1.0 + 2.0 * site.near);
  let peel = coverage(traces.chips, peelShare, 0.02, m.grungeTile * CHIP_FEATURE, site);
  let peelEdge = 4.0 * peel * (1.0 - peel);
  finish = applyCoat(finish, Coat(m.peelColor, 0.8, 0.0), peel * 0.6 + peelEdge * 0.3, 0.3);
  finish.bend += twitch(site, traces, m.twitchStrength, m.twitchPeriod);

  // 透光被筋和积血挡住，亮处才有脉络。
  let through = m.translucency * (0.35 + 0.65 * site.part) * (1.0 - 0.45 * raised) * (1.0 - 0.6 * peel);
  let facing = saturate(dot(site.worldNormal, input.viewDirection));
  let core = pow(facing, 2.0 + 3.0 * m.glowFocus);
  let glow = mix(m.glowRimColor * mix(0.6, 0.12, m.glowFocus), m.glowColor, core);
  let blocked = (1.0 - 0.7 * raised) * (1.0 - 0.75 * vessels) * (0.7 + 0.4 * relief.height) * (0.8 + 0.4 * traces.blotch);
  finish.emissive += glow * m.glowLuminance * glowState(input) * blocked * (0.3 + 0.7 * site.part);
  return withShading(finishSurface(input, site, finish), SHADING_SUBSURFACE, through);
}
