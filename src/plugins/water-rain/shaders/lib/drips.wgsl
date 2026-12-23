// 檐口的滴水点，由 rain/collect_drips.wgsl 从挡雨深度图里找出来。
// 每滴水在哪里、落了没有，都是时间的纯函数；画水滴、画水花、推水面三处用同一份。
#include "engine/shaders/frame.wgsl"
#include "plugins/water-rain/shaders/lib/random.wgsl"
#include "plugins/water-rain/shaders/lib/drips_format.wgsl"

struct DripLook {
  /** 檐口此刻的水量，0–1。 */
  runoff: f32,
  /** 每处每秒最多几滴。 */
  rate: f32,
  width: f32,
  shutter: f32,
  color: vec3f,
  brightness: f32,
  splashHeight: f32,
  /** 沿檐口每隔多远聚成一股，米。 */
  clump: f32,
  streamWidth: f32,
}

@group(1) @binding(20) var<storage, read> dripSites: array<DripSite>;
@group(1) @binding(21) var<uniform> dripLook: DripLook;

/** 同一处同时在空中的最多几滴。与 dripField.ts 的 DROPS_PER_SITE 相同。 */
const DROPS_PER_SITE = 4u;
const GRAVITY = 9.81;
/** 水珠在檐口挂着长大的时间，秒。 */
const HANG_TIME = 0.14;
const SPLASH_TIME = 0.24;

/** 檐口的水不是均匀往下淌的：波谷和铆钉之间聚成一股一股。返回这一处分到的水，0–1。 */
fn streamFlow(site: DripSite) -> f32 {
  let along = vec2i(round(site.edge.xz / dripLook.clump));
  let clump = random2(bitcast<u32>(along.x), bitcast<u32>(along.y)).x;
  let offset = site.edge.xz / dripLook.clump - vec2f(along);
  let share = (1.0 - smoothstep(0.15, 0.5, length(offset))) * smoothstep(0.25, 0.7, clump);
  return dripLook.runoff * site.supply * share;
}

struct Drop {
  position: vec3f,
  speed: f32,
  /** 这一处的水量，决定是滴还是淌。 */
  flow: f32,
  /** 落地后过了多久，秒；还在空中是负数。 */
  sinceLanding: f32,
  seed: u32,
  alive: bool,
}

fn dropAt(instance: u32) -> Drop {
  let site = dripSites[instance / DROPS_PER_SITE];
  let slot = f32(instance % DROPS_PER_SITE) / f32(DROPS_PER_SITE);
  let fallTime = sqrt(2.0 * max(site.edge.y - site.ground, 0.0) / GRAVITY);
  let period = max(f32(DROPS_PER_SITE) / dripLook.rate, HANG_TIME + fallTime + SPLASH_TIME);
  let clock = frame.time / period + slot + random2(site.seed, 17u).x;
  let chance = random4(site.seed, u32(floor(clock)) * DROPS_PER_SITE + instance % DROPS_PER_SITE);
  let age = fract(clock) * period - HANG_TIME;
  let falling = clamp(age, 0.0, fallTime);
  let flow = dripLook.runoff * site.supply;

  var drop: Drop;
  // 每滴挂的位置差一点，不会排成笔直的一条线。
  let spread = (chance.y - 0.5) * 0.09;
  // 越落越散，落点不排成一条线。
  let scatter = falling / max(fallTime, 1e-3) * (chance.zw - 0.5) * vec2f(0.3, 0.22);
  let along = vec2f(-site.outward.y, site.outward.x) * (spread + scatter.x) + site.outward * (0.02 + scatter.y);
  drop.position = vec3f(site.edge.x + along.x, site.edge.y - 0.5 * GRAVITY * falling * falling, site.edge.z + along.y);
  drop.speed = GRAVITY * falling;
  drop.flow = flow;
  drop.sinceLanding = age - fallTime;
  drop.seed = hash2u(vec2u(site.seed, u32(floor(clock)))).x;
  drop.alive = chance.x < flow;
  return drop;
}
