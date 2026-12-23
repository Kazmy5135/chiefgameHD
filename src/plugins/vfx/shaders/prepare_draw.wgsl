// check: SHADOW_SAMPLES=1u VOLUME_SAMPLES=2u
// 模拟之后、绘制之前：剔掉看不见的粒子，算排序键，给汽团算六个方向的受光。
#include "engine/shaders/sampling.wgsl"
#include "engine/shaders/indirect.wgsl"
#include "plugins/vfx/shaders/lib/particle.wgsl"
#include "plugins/vfx/shaders/lib/emitter.wgsl"
#include "plugins/vfx/shaders/lib/incident_light.wgsl"
#include "plugins/vfx/shaders/lib/particle_light.wgsl"
#include "plugins/vfx/shaders/lib/scattering.wgsl"
#include "plugins/vfx/shaders/lib/sprite.wgsl"
#include "plugins/vfx/shaders/lib/steam_grid.wgsl"

// 排序键的高 16 位：热气在最前，其余由远到近，看不见的在最后
const KEY_VISIBLE = 0x8000u;
const KEY_HIDDEN = 0xffffu;
const KEY_NEAREST = 0.05;
const KEY_FARTHEST = 500.0;
const INVISIBLE = 0.004;

struct Lighting {
  // 局部灯照在汽上的亮度倍数，和雾用同一个
  lampScattering: f32,
}

@group(1) @binding(0) var<storage, read> blocks: array<Block>;
@group(1) @binding(1) var<storage, read> particles: array<Particle>;
// 高 16 位是键，低 16 位是槽
@group(1) @binding(2) var<storage, read_write> order: array<u32>;
@group(1) @binding(3) var<storage, read_write> particleLights: array<ParticleLight>;
// 两组间接绘制参数，每组四个数：热气、其余
@group(1) @binding(4) var<storage, read_write> drawArguments: array<atomic<u32>, 8>;
@group(1) @binding(5) var<uniform> lighting: Lighting;

@compute @workgroup_size(64)
fn prepareDraw(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) index: u32) {
  let slot = blocks[group.x].firstSlot + index;
  let particle = particles[slot];
  let entry = group.x * 64u + index;
  order[entry] = (KEY_HIDDEN << 16u) | slot;
  if (!isAlive(particle)) {
    return;
  }
  let curves = sampleCurves(particle.layer, lifeFraction(particle));
  let radius = 0.5 * particleSize(particle, curves);
  let clip = frame.viewProjection * vec4f(particle.position, 1.0);
  if (curves.y < INVISIBLE || !isInView(clip, radius)) {
    return;
  }

  let isHaze = layers[particle.layer].kind == KIND_HAZE;
  order[entry] = (depthKey(clip.w, isHaze) << 16u) | slot;
  if (isHaze) {
    atomicAdd(&drawArguments[1], 1u);
    atomicAdd(&drawArguments[7], 1u);
  } else {
    atomicAdd(&drawArguments[5], 1u);
  }
  let kind = layers[particle.layer].kind;
  if (kind == KIND_SMOKE || kind == KIND_MOTE) {
    particleLights[slot] = gatherLight(particle, radius, clip);
  }
}

fn isInView(clip: vec4f, radius: f32) -> bool {
  if (clip.w < -radius) {
    return false;
  }
  // 半径换算到裁剪空间；放宽一点，拖长的火花也不会被提前剔掉
  let scale = max(length(vec3f(frame.viewProjection[0].x, frame.viewProjection[1].x, frame.viewProjection[2].x)),
    length(vec3f(frame.viewProjection[0].y, frame.viewProjection[1].y, frame.viewProjection[2].y)));
  return all(abs(clip.xy) <= vec2f(max(clip.w, 0.0) + (radius * 2.0 + 0.2) * scale));
}

fn depthKey(viewDepth: f32, isHaze: bool) -> u32 {
  let position = saturate(log(max(viewDepth, KEY_NEAREST) / KEY_NEAREST) / log(KEY_FARTHEST / KEY_NEAREST));
  let farFirst = u32((1.0 - position) * f32(KEY_VISIBLE - 2u));
  return select(farFirst | KEY_VISIBLE, farFirst, isHaze);
}

fn gatherLight(particle: Particle, radius: f32, clip: vec4f) -> ParticleLight {
  let basis = cameraFacingBasis(particle.position, particle.rotation, (particle.seed & 2u) != 0u);
  let axes = array<vec3f, 6>(basis.right, -basis.right, basis.up, -basis.up, basis.front, -basis.front);
  let anisotropy = layers[particle.layer].look.y;
  var gathered: array<vec3f, 6>;

  // 环境光：六个方向各三分之一。汽团自己平均挡掉一半，合起来正好等于四周的亮度。
  // 浮尘不收：它太小，只有被光直射的那一下才看得见
  let takesAmbient = layers[particle.layer].kind == KIND_SMOKE;
  for (var i = 0u; i < 6u && takesAmbient; i++) {
    gathered[i] = sampleIrradiance(particle.position, axes[i]) / 3.0;
  }

  // 阴影在汽团的体积里取几个点平均，走进屋檐时是慢慢变暗的
  let noise = randomFor(particle.seed, SALT_LOOK).z;
  let uv = clamp(uvFromClip(clip.xy / max(clip.w, frame.near)), vec2f(0.0), vec2f(1.0));
  let viewDepth = max(clip.w, frame.near);
  for (var i = 0u; i < VOLUME_SAMPLES; i++) {
    let disk = vogelDisk(i, VOLUME_SAMPLES, noise * 2.0 * PI);
    let height = fract(noise + f32(i) * 0.618034) - 0.5;
    let position = particle.position + (basis.right * disk.x + basis.up * disk.y + basis.front * height) * radius * 0.7;

    let sun = incidentSun(position, viewDepth, noise);
    let shade = steamOpticalDepth(position, sun.direction, radius * 0.6);
    addLight(&gathered, axes, sun, shade, anisotropy);
    var cursor = beginLights(uv, viewDepth);
    while (nextLight(&cursor)) {
      var lamp = incidentLocal(lights[cursor.light], position, radius, noise);
      lamp.irradiance *= lighting.lampScattering;
      addLight(&gathered, axes, lamp, 0.0, anisotropy);
    }
  }

  var packed: ParticleLight;
  for (var i = 0u; i < 6u; i++) {
    packed.axes[i] = packSharedExponent(gathered[i]);
  }
  return packed;
}

// 把一束光按夹角余弦的平方分给六个方向，六份加起来是一整束
fn addLight(gathered: ptr<function, array<vec3f, 6>>, axes: array<vec3f, 6>, light: IncidentLight, shade: f32, anisotropy: f32) {
  let cosine = dot(-light.direction, axes[AXIS_FRONT]);
  let scattered = multipleScattering(shade, cosine, anisotropy);
  let color = light.irradiance * scattered * frame.exposure / (PI * f32(VOLUME_SAMPLES));
  for (var i = 0u; i < 6u; i++) {
    let facing = max(dot(light.direction, axes[i]), 0.0);
    (*gathered)[i] += color * facing * facing;
  }
}
