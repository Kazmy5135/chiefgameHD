// 所有面片粒子共用的顶点阶段：按排好的次序取粒子，撑开成一块面。
#include "engine/shaders/frame.wgsl"
#include "plugins/vfx/shaders/lib/particle.wgsl"
#include "plugins/vfx/shaders/lib/particle_light.wgsl"
#include "plugins/vfx/shaders/lib/sprite.wgsl"

@group(1) @binding(0) var<storage, read> particles: array<Particle>;
@group(1) @binding(1) var<storage, read> order: array<u32>;
@group(1) @binding(2) var<storage, read> particleLights: array<ParticleLight>;

struct Sprite {
  @builtin(position) position: vec4f,
  // 面片上的位置，-1 到 1，y 向上
  @location(0) local: vec2f,
  @location(1) worldPosition: vec3f,
  @location(2) @interpolate(flat) slot: u32,
  // 半宽、半长，米
  @location(3) @interpolate(flat) extent: vec2f,
  // 太细的线会撑到一个像素宽，亮度按这个比例补回去
  @location(4) @interpolate(flat) coverage: f32,
  @location(5) @interpolate(flat) axisUp: vec3f,
  @location(6) @interpolate(flat) axisFront: vec3f,
  @location(7) @interpolate(flat) curves: vec4f,
}

// sprite.local 在横、竖相邻像素间的变化。求导只能在分支外面做，所以先算好再传进各种外观
struct Footprint {
  dx: vec2f,
  dy: vec2f,
}

struct Placement {
  basis: SpriteBasis,
  center: vec3f,
  extent: vec2f,
  coverage: f32,
}

@vertex
fn spriteVertex(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Sprite {
  let slot = order[instance] & 0xffffu;
  let particle = particles[slot];
  let curves = sampleCurves(particle.layer, lifeFraction(particle));
  let placement = placeSprite(particle, 0.5 * particleSize(particle, curves));

  // 两个三角形的四角：0 1 2、2 1 3
  let index = array<u32, 6>(0u, 1u, 2u, 2u, 1u, 3u)[vertex];
  let corner = vec2f(f32(index & 1u), f32(index >> 1u)) * 2.0 - 1.0;
  let offset = placement.basis.right * corner.x * placement.extent.x + placement.basis.up * corner.y * placement.extent.y;
  let world = placement.center + offset;

  var sprite: Sprite;
  sprite.position = frame.viewProjection * vec4f(world, 1.0);
  sprite.local = corner;
  sprite.worldPosition = world;
  sprite.slot = slot;
  sprite.extent = placement.extent;
  sprite.coverage = placement.coverage;
  sprite.axisUp = placement.basis.up;
  sprite.axisFront = placement.basis.front;
  sprite.curves = curves;
  return sprite;
}

fn placeSprite(particle: Particle, radius: f32) -> Placement {
  let look = layers[particle.layer].look;
  switch layers[particle.layer].kind {
    case KIND_SPARK: {
      return placeStreak(particle, radius, look.y);
    }
    case KIND_LIQUID: {
      if (particle.isStuck != 0u) {
        return placeSmear(particle, radius);
      }
      return placeStreak(particle, radius, look.y);
    }
    case KIND_FLAME: {
      // 灯火竖着，喷出来的火舌顺着去的方向；绕这根轴转向相机，底部固定在原处
      let speed = length(particle.velocity);
      let up = normalize(mix(vec3f(0.0, 1.0, 0.0), particle.velocity / max(speed, 1e-4), smoothstep(0.3, 1.5, speed)));
      let toCamera = normalize(frame.cameraPosition - particle.position);
      let front = normalize(toCamera - up * dot(toCamera, up) + vec3f(1e-5, 0.0, 0.0));
      let height = radius * look.y;
      return Placement(SpriteBasis(cross(up, front), up, front), particle.position + up * height * 0.8, vec2f(radius, height), 1.0);
    }
    case KIND_SLICK: {
      // 平躺在水面上
      let c = cos(particle.rotation);
      let s = sin(particle.rotation);
      let basis = SpriteBasis(vec3f(c, 0.0, s), vec3f(s, 0.0, -c), vec3f(0.0, 1.0, 0.0));
      return Placement(basis, particle.position, vec2f(radius), 1.0);
    }
    case KIND_MOTE: {
      let basis = cameraFacingBasis(particle.position, 0.0, false);
      let halfWidth = max(radius, length(frame.cameraPosition - particle.position) * pixelAngle());
      return Placement(basis, particle.position, vec2f(halfWidth), radius / halfWidth);
    }
    default: {
      let basis = cameraFacingBasis(particle.position, particle.rotation, (particle.seed & 2u) != 0u);
      return Placement(basis, particle.position, vec2f(radius), 1.0);
    }
  }
}

// 画面正中一个像素张开的角度，弧度
fn pixelAngle() -> f32 {
  let row = vec3f(frame.viewProjection[0].x, frame.viewProjection[1].x, frame.viewProjection[2].x);
  return 2.0 * frame.inverseResolution.x / length(row);
}

// 沿速度方向拉长，宽度至少一个像素
fn placeStreak(particle: Particle, radius: f32, seconds: f32) -> Placement {
  let front = normalize(frame.cameraPosition - particle.position);
  let speed = length(particle.velocity);
  let heading = select(vec3f(0.0, 1.0, 0.0), particle.velocity / max(speed, 1e-4), speed > 1e-3);
  let across = cross(heading, front);
  let right = select(normalize(cross(vec3f(0.0, 1.0, 0.001), front)), normalize(across), length(across) > 1e-3);
  let up = cross(front, right);
  // 正对着飞过来时看不出长度
  let apparent = speed * seconds * abs(dot(heading, up));
  let distance = length(frame.cameraPosition - particle.position);
  let pixel = distance * pixelAngle();
  let halfWidth = max(radius, pixel * 0.6);
  let extent = vec2f(halfWidth, halfWidth + apparent * 0.5);
  return Placement(SpriteBasis(right, up, front), particle.position - heading * apparent * 0.5, extent, radius / halfWidth);
}

// 贴在面上的流痕：粘住越久、流得越远，拖得越长
fn placeSmear(particle: Particle, dropRadius: f32) -> Placement {
  // 拍在面上摊开，各滴摊得多少不一
  let splash = 0.8 + 1.8 * randomFor(particle.seed, SALT_LOOK).y;
  let radius = dropRadius * (1.0 + splash * saturate(particle.age * 8.0));
  let normal = particle.normal;
  let down = vec3f(0.0, -1.0, 0.0);
  let slope = down - normal * dot(down, normal);
  let steepness = length(slope);
  let sideways = orthonormalBasis(normal)[0];
  let along = select(sideways, slope / max(steepness, 1e-4), steepness > 0.05);
  let up = -along;
  let right = normalize(cross(up, normal));
  let stretch = 1.0 + steepness * min(particle.age * layers[particle.layer].collision.x * 12.0, 4.0);
  let center = particle.position + up * radius * (stretch - 1.0) + normal * 0.008;
  return Placement(SpriteBasis(right, up, normal), center, vec2f(radius, radius * stretch), 1.0);
}
