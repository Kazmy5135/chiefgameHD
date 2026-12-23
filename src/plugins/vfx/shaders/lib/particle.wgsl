// 粒子的状态。60–69 号绑定归 vfx 的共用文件。
#include "engine/shaders/noise.wgsl"
#include "plugins/vfx/shaders/lib/layer.wgsl"

struct Particle {
  position: vec3f,
  age: f32,
  velocity: vec3f,
  // 0 表示空槽
  life: f32,
  // 粘住的那个面的法线；跟着发射器走的，是发射器的 +Y
  normal: vec3f,
  // CONTACT_*
  contact: u32,
  rotation: f32,
  // 每秒转多少；碰上东西以后不转了，改存碰上时的 age
  spin: f32,
  seed: u32,
  layer: u32,
}

// 液体碰上东西以后变成了什么
const CONTACT_NONE = 0u;
// 粘在面上
const CONTACT_STUCK = 1u;
// 摊在水面上
const CONTACT_AFLOAT = 2u;
// 溅起来的小滴
const CONTACT_SPLASHED = 3u;

// 三个 0–1 的随机数；同一个粒子用不同的 salt 取互不相关的几组
fn randomFor(seed: u32, salt: u32) -> vec3f {
  return vec3f(hash3u(vec3u(seed, salt, 0x51ed27u))) * (1.0 / 4294967295.0);
}

const SALT_SHAPE = 1u;
const SALT_DIRECTION = 2u;
const SALT_BODY = 3u;
const SALT_LOOK = 4u;
const SALT_SPLASH = 5u;

fn isAlive(particle: Particle) -> bool {
  return particle.life > 0.0;
}

fn lifeFraction(particle: Particle) -> f32 {
  return saturate(particle.age / particle.life);
}

fn timeSinceContact(particle: Particle) -> f32 {
  return particle.age - particle.spin;
}

// 从碰上东西到消失走了几成
fn contactFraction(particle: Particle) -> f32 {
  return saturate(timeSinceContact(particle) / max(particle.life - particle.spin, 1e-3));
}

// 粘在竖直面上淌了多远，按每秒淌 1 米算：每一滴快慢不同，越淌越慢
fn creepDistance(particle: Particle) -> f32 {
  let age = timeSinceContact(particle);
  let remaining = max(particle.life - particle.spin, 1e-3);
  return creepPace(particle) * age * (1.0 - 0.5 * age / remaining);
}

fn creepPace(particle: Particle) -> f32 {
  return mix(0.15, 1.0, pow(randomFor(particle.seed, SALT_LOOK).x, 2.0));
}

// 当前直径，米
fn particleSize(particle: Particle, curves: vec4f) -> f32 {
  let bounds = layers[particle.layer].size;
  let shrink = select(1.0, layers[particle.layer].collision.y, particle.contact == CONTACT_SPLASHED);
  return mix(bounds.x, bounds.y, randomFor(particle.seed, SALT_BODY).x) * curves.x * shrink;
}
