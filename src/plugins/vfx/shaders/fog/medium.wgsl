// 空气里有多少水汽：随高度变稀的大雾、贴着水面的一层、各处的汽团、粒子喷出来的汽。
#include "engine/shaders/frame.wgsl"
#include "plugins/vfx/shaders/fog/atmosphere.wgsl"
#include "plugins/vfx/shaders/lib/noise_volume.wgsl"
#include "plugins/vfx/shaders/lib/steam_grid.wgsl"

const MAX_FOG_BANKS = 24;
// 高过厚度这么多倍，贴水的汽薄得看不见了，不用算
const THIN_MIST = 5.0;
// 汽加浓的那份雾，离镜头多近以内完全让开、多远以外照旧，米
const STEAM_CLEAR = vec2f(2.5, 7.0);

struct FogBank {
  // 世界坐标到单位球的三行变换
  toLocalX: vec4f,
  toLocalY: vec4f,
  toLocalZ: vec4f,
  color: vec3f,
  density: f32,
  breakup: f32,
  rise: f32,
  ambient: f32,
  grain: f32,
  wisps: f32,
}

struct FogBanks {
  items: array<FogBank, MAX_FOG_BANKS>,
  count: u32,
}

struct Air {
  // 从开场到现在跟着风走了多远；风会变，不能用风速乘时间
  travel: vec3f,
}

@group(1) @binding(66) var<uniform> fogBanks: FogBanks;
@group(1) @binding(67) var<uniform> air: Air;

// 单位都是 1/米。水汽几乎不吸收光，散射就等于消光乘颜色
struct Medium {
  scattering: vec3f,
  // 其中能被四周漫射光照亮的部分
  ambientScattering: vec3f,
  extinction: f32,
}

fn mediumAt(position: vec3f) -> Medium {
  let height = max(position.y - max(frame.waterLevel, frame.lowestGround), 0.0);

  // 大雾：浓淡不匀，跟着风走
  let patches = sampleShapeNoise((position - air.travel) / atmosphere.patchScale);
  let uneven = 1.0 + atmosphere.patchAmount * (patches.r * 1.4 + patches.g * 0.6 - 1.0) * 2.0;
  let away = distance(position, frame.cameraPosition);
  let clear = atmosphere.clearDistance;
  var density = frame.fogDensity * exp(-height / frame.fogHeight) * max(uneven, 0.0) * smoothstep(clear.x, clear.y, away);

  let mist = surfaceMist(position, height, patches.r);
  density += mist * smoothstep(clear.x * 0.5, clear.y * 0.5, away);

  // 汽浓的地方雾也浓；人就站在汽里时，镜头和人之间的这一段要让开
  let steam = sampleSteam(position) * atmosphere.steamCoupling * smoothstep(STEAM_CLEAR.x, STEAM_CLEAR.y, away);
  let scattering = frame.fogColor * atmosphere.tint * density + steam.y;
  var medium = Medium(scattering, scattering, density + steam.x);
  addFogBanks(position, &medium);
  return medium;
}

// 水面上的汽：聚成一团一团，团里一缕一缕往上冒，离水面越高越碎
fn surfaceMist(position: vec3f, height: f32, patches: f32) -> f32 {
  let lift = height / atmosphere.mistHeight;
  if (lift > THIN_MIST) {
    return 0.0;
  }
  // 贴着水面取，一团汽上下是一体的
  let drift = position.xz - air.travel.xz * 0.3;
  let clump = sampleShapeNoise(vec3f(drift.x, 0.0, drift.y) / atmosphere.mistClumpScale);
  let edge = 1.0 - atmosphere.mistCover;
  let gathered = smoothstep(edge - 0.12, edge + 0.22, clump.r * 0.8 + clump.g * 0.2);
  let mistPosition = (position - air.travel * 0.5 - vec3f(0.0, atmosphere.mistRise * frame.time, 0.0)) / atmosphere.mistScale;
  let wisps = sampleShapeNoise(mistPosition * vec3f(1.0, 0.6, 1.0));
  let torn = smoothstep(0.15 + 0.4 * saturate(lift * 0.5), 0.95, wisps.g * 0.7 + wisps.a * 0.3 + patches * 0.35);
  return atmosphere.mistDensity * frame.steam * exp(-lift) * torn * gathered * 2.0;
}

fn addFogBanks(position: vec3f, medium: ptr<function, Medium>) {
  for (var i = 0u; i < fogBanks.count; i++) {
    let point = vec4f(position, 1.0);
    let local = vec3f(
      dot(fogBanks.items[i].toLocalX, point),
      dot(fogBanks.items[i].toLocalY, point),
      dot(fogBanks.items[i].toLocalZ, point),
    );
    let inside = 1.0 - dot(local, local);
    if (inside <= 0.0) {
      continue;
    }
    // 从边上往里啃，中间最后才散
    let flow = vec3f(0.0, fogBanks.items[i].rise * frame.time, 0.0);
    let noise = sampleShapeNoise((position - flow) / fogBanks.items[i].grain);
    let bite = fogBanks.items[i].breakup * (1.3 - noise.g * 1.2 - noise.a * 0.4);
    // 噪声取中间值的地方连成一条条弯丝，再让它一段有一段没有
    let ridge = 1.0 - abs(noise.r * 2.0 - 1.0);
    let strands = smoothstep(0.55, 0.98, ridge) * smoothstep(0.25, 0.7, noise.g);
    let density = fogBanks.items[i].density * smoothstep(0.0, 0.6, inside - bite) * mix(1.0, strands, fogBanks.items[i].wisps);
    let scattering = fogBanks.items[i].color * density;
    (*medium).scattering += scattering;
    (*medium).ambientScattering += scattering * fogBanks.items[i].ambient;
    (*medium).extinction += density;
  }
}
