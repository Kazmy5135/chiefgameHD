// 粒子模拟：一个工作组管一块 64 个槽，正好属于同一个发射器。
// 哪个槽在这一步出生由序号直接算出来，不用原子计数，所以每次重放完全一样。
#include "plugins/vfx/shaders/lib/particle.wgsl"
#include "plugins/vfx/shaders/lib/emitter.wgsl"
#include "plugins/vfx/shaders/lib/noise_volume.wgsl"
#include "plugins/vfx/shaders/lib/scene_contact.wgsl"

const GRAVITY = 9.81;
const ENDLESS = 1e9;
// 发射器关掉以后，长明的粒子（灯火）多少秒内熄灭
const SNUFF_TIME = 0.25;
// 弹得比这还慢就停住，米/秒
const REST_SPEED = 0.25;
// 溅起来的小滴最多再活多少秒
const SPLASH_LIFE = 0.55;

struct Step {
  dt: f32,
  time: f32,
}

@group(1) @binding(0) var<uniform> step: Step;
@group(1) @binding(1) var<storage, read> emitters: array<Emitter>;
@group(1) @binding(2) var<storage, read> blocks: array<Block>;
@group(1) @binding(3) var<storage, read_write> particles: array<Particle>;

@compute @workgroup_size(64)
fn simulate(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) index: u32) {
  let block = blocks[group.x];
  let emitter = emitters[block.emitter];
  let slot = block.firstSlot + index;
  let lane = block.firstLane + index;
  let order = (lane + emitter.capacity - emitter.spawnFirst % emitter.capacity) % emitter.capacity;

  if (order < emitter.spawnCount) {
    particles[slot] = spawn(emitter, order);
    return;
  }
  var particle = particles[slot];
  if (!isAlive(particle)) {
    return;
  }
  let isSnuffed = hasFlag(emitter.layer, FLAG_SUSTAINED) && emitter.isActive == 0u;
  if (isSnuffed && particle.life == ENDLESS) {
    particle.life = particle.age + SNUFF_TIME;
  }
  if (hasFlag(emitter.layer, FLAG_FOLLOW)) {
    particles[slot] = ride(particle, emitter, step.dt);
    return;
  }
  particles[slot] = advance(particle, step.dt);
}

fn spawn(emitter: Emitter, order: u32) -> Particle {
  let layer = emitter.layer;
  let seed = hash3u(vec3u(emitter.seed, emitter.spawnFirst + order, 7u)).x;
  let body = randomFor(seed, SALT_BODY);
  let look = randomFor(seed, SALT_LOOK);
  // 在这一步里的哪个时刻出生；错开之后喷得再快也是连续的，不是一层一层
  let birth = (f32(order) + look.x) / f32(emitter.spawnCount);

  let local = spawnPoint(layer, randomFor(seed, SALT_SHAPE));
  var direction = spawnDirection(layer, randomFor(seed, SALT_DIRECTION));
  if (hasFlag(layer, FLAG_OUTWARD) && length(local) > 1e-4) {
    // orthonormalBasis 的第三列是给定的轴，换到 +Y 的位置上
    let basis = orthonormalBasis(normalize(local));
    direction = basis[0] * direction.x + basis[2] * direction.y + basis[1] * direction.z;
  }
  let speed = mix(layers[layer].speed.x, layers[layer].speed.y, body.y) * emitter.vigor;
  let toWorld = emitterAxes(emitter);
  let toWorldDirection = mat3x3f(normalize(emitter.axisX), normalize(emitter.axisY), normalize(emitter.axisZ));

  var particle: Particle;
  particle.position = mix(emitter.previousPosition, emitter.position, birth) + toWorld * local;
  particle.velocity = toWorldDirection * direction * speed + emitter.velocity * layers[layer].inheritVelocity;
  particle.life = select(mix(layers[layer].life.x, layers[layer].life.y, body.z), ENDLESS, hasFlag(layer, FLAG_SUSTAINED));
  particle.rotation = look.y * 2.0 * PI;
  particle.spin = mix(layers[layer].spin.x, layers[layer].spin.y, look.z) * select(-1.0, 1.0, (seed & 1u) == 0u);
  particle.seed = seed;
  particle.layer = layer;
  particle.normal = toWorldDirection[1];
  return advance(particle, step.dt * (1.0 - birth));
}

fn spawnPoint(layer: u32, random: vec3f) -> vec3f {
  let size = layers[layer].shapeSize;
  let angle = random.x * 2.0 * PI;
  switch layers[layer].shapeKind {
    case SHAPE_DISC: {
      let radius = sqrt(mix(size.y * size.y, size.x * size.x, random.y));
      return vec3f(cos(angle), 0.0, sin(angle)) * radius;
    }
    case SHAPE_BOX: {
      return (random * 2.0 - 1.0) * size;
    }
    case SHAPE_DOME: {
      let ring = sqrt(1.0 - random.y * random.y);
      return vec3f(cos(angle) * ring, random.y, sin(angle) * ring) * size.x;
    }
    default: {
      let height = random.y * 2.0 - 1.0;
      let ring = sqrt(1.0 - height * height);
      return vec3f(cos(angle) * ring, height, sin(angle) * ring) * size.x * pow(random.z, 1.0 / 3.0);
    }
  }
}

// 以 +Y 为轴的圆锥里均匀取一个方向
fn spawnDirection(layer: u32, random: vec3f) -> vec3f {
  let height = mix(1.0, layers[layer].spreadCosine, random.x);
  let ring = sqrt(max(0.0, 1.0 - height * height));
  let angle = random.y * 2.0 * PI;
  return vec3f(cos(angle) * ring, height, sin(angle) * ring);
}

// 跟着发射器走：位置由出生时的那几个随机数重新算，不用另外存
fn ride(previous: Particle, emitter: Emitter, dt: f32) -> Particle {
  var particle = previous;
  particle.age += dt;
  if (particle.age >= particle.life) {
    particle.life = 0.0;
  }
  let local = spawnPoint(particle.layer, randomFor(particle.seed, SALT_SHAPE));
  particle.position = emitter.position + emitterAxes(emitter) * local;
  particle.normal = normalize(emitter.axisY);
  particle.velocity = emitter.velocity;
  return particle;
}

fn emitterAxes(emitter: Emitter) -> mat3x3f {
  return mat3x3f(emitter.axisX, emitter.axisY, emitter.axisZ);
}

fn advance(previous: Particle, dt: f32) -> Particle {
  var particle = previous;
  particle.age += dt;
  if (particle.age >= particle.life) {
    particle.life = 0.0;
    return particle;
  }
  if (particle.contact == CONTACT_STUCK) {
    return creep(particle, dt);
  }
  if (particle.contact == CONTACT_AFLOAT) {
    return drift(particle, dt);
  }
  // 溅起来的不转；弹的东西停在地上也不再转
  let isTurning = particle.contact == CONTACT_NONE
    && (layers[particle.layer].collisionMode != COLLISION_BOUNCE || length(particle.velocity) > REST_SPEED);
  particle.rotation += select(0.0, particle.spin * dt, isTurning);
  particle.velocity = applyForces(particle, dt);
  particle.position += particle.velocity * dt;
  return collide(particle);
}

fn applyForces(particle: Particle, dt: f32) -> vec3f {
  let layer = particle.layer;
  let heat = exp(-particle.age / layers[layer].cooling);
  let lift = vec3f(0.0, layers[layer].buoyancy * heat - GRAVITY * layers[layer].gravity, 0.0);

  // 涡随时间往上漂，静止的发射器喷出来的形状才不会每次都一样
  let sample = particle.position * layers[layer].turbulenceFrequency - vec3f(0.0, step.time * 0.35, 0.0);
  let growth = saturate(particle.age / max(layers[layer].turbulenceGrowth, 1e-3));
  let eddies = sampleCurl(sample) * layers[layer].turbulenceStrength * growth;
  let air = frame.wind * layers[layer].wind + eddies;

  // 阻力按解析解走，步子再大也不会发散
  let drag = layers[layer].drag;
  let decay = exp(-drag * dt);
  let push = select((1.0 - decay) / max(drag, 1e-4), dt, drag < 1e-4);
  return air + (particle.velocity - air) * decay + lift * push;
}

fn collide(moved: Particle) -> Particle {
  var particle = moved;
  let layer = particle.layer;
  let mode = layers[layer].collisionMode;
  if (mode == COLLISION_NONE) {
    return particle;
  }
  let size = particleSize(particle, sampleCurves(layer, lifeFraction(particle)));
  // 汽团是软的，碰撞半径比看上去小
  let contact = findContact(particle.position, size * select(0.5, 0.3, mode == COLLISION_SLIDE));
  if (!contact.isTouching) {
    return particle;
  }
  let into = min(dot(particle.velocity, contact.normal), 0.0);
  // 正往外飞的不算碰上：从地面上崩起来的，一出生就贴着地
  if (into == 0.0 && mode != COLLISION_SLIDE) {
    return particle;
  }
  switch mode {
    case COLLISION_SLIDE: {
      particle.velocity -= contact.normal * into;
      // 慢慢推出来，一下子弹开会看见跳
      particle.position += contact.normal * contact.penetration * 0.2;
    }
    case COLLISION_BOUNCE: {
      if (contact.isWater) {
        particle.life = 0.0;
        return particle;
      }
      particle.velocity = bounce(particle, contact.normal, into);
      particle.position += contact.normal * contact.penetration;
    }
    case COLLISION_SPLASH: {
      return splash(particle, contact, into);
    }
    default: {
      return settle(particle, contact, size);
    }
  }
  return particle;
}

// 粘在碰到的面上；落进水里的摊在水面上，配置里没写摊开多大就沉下去
fn settle(moved: Particle, contact: Contact, size: f32) -> Particle {
  var particle = moved;
  if (contact.isWater && layers[particle.layer].collision.y == 0.0) {
    particle.life = 0.0;
    return particle;
  }
  particle.contact = select(CONTACT_STUCK, CONTACT_AFLOAT, contact.isWater);
  particle.spin = particle.age;
  particle.normal = contact.normal;
  particle.position += contact.normal * (contact.penetration - size * 0.5);
  // 摊在水面上的还带着一点原来的劲
  particle.velocity = select(vec3f(0.0), particle.velocity * vec3f(0.12, 0.0, 0.12), contact.isWater);
  return particle;
}

// 撞碎一次，变成往外崩的小滴；小滴再落下来就没了
fn splash(moved: Particle, contact: Contact, into: f32) -> Particle {
  var particle = moved;
  if (particle.contact == CONTACT_SPLASHED) {
    particle.life = 0.0;
    return particle;
  }
  let random = randomFor(particle.seed, SALT_SPLASH);
  let basis = orthonormalBasis(contact.normal);
  let angle = random.x * 2.0 * PI;
  let sideways = basis[0] * cos(angle) + basis[1] * sin(angle);
  let along = particle.velocity - contact.normal * into;
  let speed = abs(into) * layers[particle.layer].collision.x * (0.25 + random.y);
  particle.contact = CONTACT_SPLASHED;
  particle.spin = particle.age;
  particle.velocity = contact.normal * speed + sideways * speed * (0.3 + 0.7 * random.z) + along * 0.35;
  particle.position += contact.normal * contact.penetration;
  particle.life = min(particle.life, particle.age + SPLASH_LIFE * (0.4 + 0.6 * random.z));
  return particle;
}

fn bounce(particle: Particle, normal: vec3f, into: f32) -> vec3f {
  let restitution = layers[particle.layer].collision.x;
  let friction = layers[particle.layer].collision.y;
  let along = particle.velocity - normal * into;
  // 铁屑不是球，每次弹的方向都偏一点
  let wobble = (randomFor(particle.seed, u32(particle.age * 240.0) + 16u) - 0.5) * abs(into) * 0.6;
  let velocity = along * (1.0 - friction) - normal * into * restitution + wobble;
  return select(velocity, vec3f(0.0), length(velocity) < REST_SPEED);
}

// 摊在水面上慢慢停下来
fn drift(afloat: Particle, dt: f32) -> Particle {
  var particle = afloat;
  particle.velocity *= exp(-1.2 * dt);
  particle.position += particle.velocity * dt;
  return particle;
}

// 粘在面上往下流：越竖直流得越快，每一滴快慢不同，越流越慢；流出边沿就掉下去
fn creep(stuck: Particle, dt: f32) -> Particle {
  var particle = stuck;
  let down = vec3f(0.0, -1.0, 0.0);
  let slope = down - particle.normal * dot(down, particle.normal);
  let slowing = 1.0 - contactFraction(particle);
  particle.velocity = slope * layers[particle.layer].collision.x * creepPace(particle) * slowing;
  particle.position += particle.velocity * dt;

  let contact = findContact(particle.position, 0.03);
  if (contact.isTouching && !contact.isWater) {
    particle.normal = normalize(mix(particle.normal, contact.normal, 0.2));
    particle.position += contact.normal * (contact.penetration - 0.03);
  } else if (isVisibleGap(particle.position)) {
    particle.contact = CONTACT_NONE;
  }
  return particle;
}

// 这一点前后都没有东西挡着，说明脚下的面真的没了，而不是被别的东西遮住
fn isVisibleGap(position: vec3f) -> bool {
  let clip = frame.viewProjection * vec4f(position, 1.0);
  let uv = uvFromClip(clip.xy / clip.w);
  if (clip.w <= frame.near || any(uv < vec2f(0.0)) || any(uv >= vec2f(1.0))) {
    return false;
  }
  let sceneDepth = viewDepthFromDepth(textureLoad(gDepth, vec2u(uv * frame.resolution), 0));
  return sceneDepth > clip.w + 0.1;
}
