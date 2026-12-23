// 从挡雨深度图里找檐口：这里挡着雨，旁边一步就空了，而且屋面是往这边倾的。
// 不用在场景里手工标屋檐，会动的蟹壳、假棚子也自动滴水。
#include "plugins/water-rain/shaders/lib/rain_impact.wgsl"
#include "plugins/water-rain/shaders/lib/random.wgsl"
#include "plugins/water-rain/shaders/lib/drips_format.wgsl"

struct Collect {
  capacity: u32,
  dropsPerSite: u32,
  minimumDrop: f32,
}
@group(1) @binding(0) var<uniform> collect: Collect;
@group(1) @binding(1) var<storage, read_write> sites: array<DripSite>;
/** drawIndirect 的参数：顶点数、实例数、0、0。实例数由 reset_drips.wgsl 清零。 */
@group(1) @binding(2) var<storage, read_write> drawArguments: array<atomic<u32>, 4>;

/** 平均隔多远一处，米。 */
const SPACING = 0.13;
/** 隔一个纹素看一次就够密了。 */
const STRIDE = 2;
/** 往屋里看这么远，确认是一片屋面，不是一根栏杆。 */
const INNER_NEAR = 0.35;
const INNER_FAR = 1.4;

fn pointAt(texel: vec2i) -> vec3f {
  let size = vec2i(textureDimensions(rainShelter));
  let inside = clamp(texel, vec2i(0), size - 1);
  return shelterPoint((vec2f(inside) + 0.5) / vec2f(size), textureLoad(rainShelter, inside, 0));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let texel = vec2i(id.xy) * STRIDE;
  let edge = pointAt(texel);
  if (edge.y < collect.minimumDrop) {
    return;
  }
  let steps = array(vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1));
  for (var i = 0; i < 4; i++) {
    let outside = pointAt(texel + steps[i] * STRIDE);
    if (edge.y - outside.y < collect.minimumDrop) {
      continue;
    }
    let near = pointAt(texel - steps[i] * i32(INNER_NEAR / shelterFrame.texelSize));
    let far = pointAt(texel - steps[i] * i32(INNER_FAR / shelterFrame.texelSize));
    // 往里走屋面要抬高，水才会流到这一边来；掉下去说明只是一根细东西。
    // 檐口常有翻边，紧挨着的地方反而低，所以远近两处取陡的那个。
    let tilt = max((near.y - edge.y) / INNER_NEAR, (far.y - edge.y) / INNER_FAR);
    let isRoof = edge.y - near.y < INNER_NEAR;
    let catchment = select(0.45, 1.0, far.y > near.y - 0.1);
    let supply = select(0.0, smoothstep(0.02, 0.2, tilt) * catchment, isRoof);
    let cell = vec2i(round(edge.xz * 20.0));
    let chance = random2(bitcast<u32>(cell.x), bitcast<u32>(cell.y));
    let density = f32(STRIDE) * shelterFrame.texelSize / SPACING;
    if (supply < 0.05 || chance.x > density) {
      return;
    }
    let slot = atomicAdd(&drawArguments[1], collect.dropsPerSite) / collect.dropsPerSite;
    if (slot >= collect.capacity) {
      atomicSub(&drawArguments[1], collect.dropsPerSite);
      return;
    }
    let toward = outside.xz - edge.xz;
    let seed = hash2u(bitcast<vec2u>(cell)).x;
    sites[slot] = DripSite(edge, max(outside.y, 0.0), normalize(toward + vec2f(1e-5, 0.0)), supply, seed);
    return;
  }
}
