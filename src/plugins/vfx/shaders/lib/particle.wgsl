// 粒子的状态。60–69 号绑定归 vfx 的共用文件。
#include "engine/shaders/noise.wgsl"
#include "plugins/vfx/shaders/lib/layer.wgsl"

struct Particle {
  position: vec3f,
  age: f32,
  velocity: vec3f,
  // 0 表示空槽
  life: f32,
  // 粘住的那个面的法线
  normal: vec3f,
  isStuck: u32,
  rotation: f32,
  spin: f32,
  seed: u32,
  layer: u32,
}

// 三个 0–1 的随机数；同一个粒子用不同的 salt 取互不相关的几组
fn randomFor(seed: u32, salt: u32) -> vec3f {
  return vec3f(hash3u(vec3u(seed, salt, 0x51ed27u))) * (1.0 / 4294967295.0);
}

const SALT_SHAPE = 1u;
const SALT_DIRECTION = 2u;
const SALT_BODY = 3u;
const SALT_LOOK = 4u;

fn isAlive(particle: Particle) -> bool {
  return particle.life > 0.0;
}

fn lifeFraction(particle: Particle) -> f32 {
  return saturate(particle.age / particle.life);
}

// 当前直径，米
fn particleSize(particle: Particle, curves: vec4f) -> f32 {
  let bounds = layers[particle.layer].size;
  return mix(bounds.x, bounds.y, randomFor(particle.seed, SALT_BODY).x) * curves.x;
}
