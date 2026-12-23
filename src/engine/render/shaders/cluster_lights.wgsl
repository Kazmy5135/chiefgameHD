// 把每盏灯分到它碰得到的簇里，结果是每簇 256 位掩码。
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/light_types.wgsl"

struct Params {
  lightCount: u32,
  // 投影矩阵对角线上的两项
  projectionScale: vec2f,
}

@group(1) @binding(0) var<uniform> params: Params;
@group(1) @binding(1) var<storage, read> lights: array<Light>;
@group(1) @binding(2) var<storage, read_write> output: array<vec4u>;

@compute @workgroup_size(16, 9, 1)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let near = sliceDepth(id.z);
  // 第一片从相机开始，最后一片一直到无穷远
  let sliceNear = select(near, 0.0, id.z == 0u);
  let sliceFar = select(sliceDepth(id.z + 1u), 1e5, id.z == u32(CLUSTER_COUNT_Z) - 1u);
  let grid = vec2f(f32(CLUSTER_COUNT_X), f32(CLUSTER_COUNT_Y));
  let low = clipFromUv(vec2f(id.xy) / grid) / params.projectionScale;
  let high = clipFromUv(vec2f(id.xy + 1u) / grid) / params.projectionScale;

  var mask = array<u32, 8>();
  for (var i = 0u; i < params.lightCount; i++) {
    let light = lights[i];
    let center = (frame.view * vec4f(light.position, 1.0)).xyz;
    if (touches(vec3f(center.xy, -center.z), light.range, low, high, sliceNear, sliceFar)) {
      mask[i / 32u] |= 1u << (i % 32u);
    }
  }
  let index = (id.x + u32(CLUSTER_COUNT_X) * (id.y + u32(CLUSTER_COUNT_Y) * id.z)) * 2u;
  output[index] = vec4u(mask[0], mask[1], mask[2], mask[3]);
  output[index + 1u] = vec4u(mask[4], mask[5], mask[6], mask[7]);
}

fn sliceDepth(slice: u32) -> f32 {
  return CLUSTER_NEAR * pow(CLUSTER_FAR / CLUSTER_NEAR, f32(slice) / f32(CLUSTER_COUNT_Z));
}

// 球和簇的包围盒是否相交；z 是朝前的距离，low/high 是单位距离处的边界（y 上大下小）
fn touches(center: vec3f, radius: f32, low: vec2f, high: vec2f, near: f32, far: f32) -> bool {
  let boxMin = vec3f(min(low.x * near, low.x * far), min(high.y * near, high.y * far), near);
  let boxMax = vec3f(max(high.x * near, high.x * far), max(low.y * near, low.y * far), far);
  let offset = center - clamp(center, boxMin, boxMax);
  return dot(offset, offset) <= radius * radius;
}
