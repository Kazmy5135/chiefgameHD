// 把蒙皮顶点变到模型空间，之后所有 pass 当普通网格画。
struct Params {
  vertexCount: u32,
}

struct SkinVertex {
  // 两个 u16 一组的骨头下标
  joints: vec2u,
  // 两个 unorm16 一组的权重
  weights: vec2u,
}

@group(1) @binding(0) var<uniform> params: Params;
@group(1) @binding(1) var<storage, read> sourcePositions: array<f32>;
// 每顶点 8 个 u32：法线 2、切线 2、uv 2、颜色 1、图集 uv 1
@group(1) @binding(2) var<storage, read> sourceAttributes: array<u32>;
@group(1) @binding(3) var<storage, read> skinVertices: array<SkinVertex>;
@group(1) @binding(4) var<storage, read> palette: array<mat4x4f>;
@group(1) @binding(5) var<storage, read_write> positions: array<f32>;
@group(1) @binding(6) var<storage, read_write> attributes: array<u32>;

const ATTRIBUTE_WORDS = 8u;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let vertex = id.x;
  if (vertex >= params.vertexCount) {
    return;
  }
  let skin = skinVertices[vertex];
  let weights = vec4f(unpack2x16unorm(skin.weights.x), unpack2x16unorm(skin.weights.y));
  let matrix =
    palette[skin.joints.x & 0xffffu] * weights.x +
    palette[skin.joints.x >> 16u] * weights.y +
    palette[skin.joints.y & 0xffffu] * weights.z +
    palette[skin.joints.y >> 16u] * weights.w;

  let p = vertex * 3u;
  let position = matrix * vec4f(sourcePositions[p], sourcePositions[p + 1u], sourcePositions[p + 2u], 1.0);
  positions[p] = position.x;
  positions[p + 1u] = position.y;
  positions[p + 2u] = position.z;

  let a = vertex * ATTRIBUTE_WORDS;
  writeDirection(a, matrix);
  writeDirection(a + 2u, matrix);
  for (var i = 4u; i < ATTRIBUTE_WORDS; i++) {
    attributes[a + i] = sourceAttributes[a + i];
  }
}

// 法线或切线，snorm16x4，w 原样保留
fn writeDirection(offset: u32, matrix: mat4x4f) {
  let xy = unpack2x16snorm(sourceAttributes[offset]);
  let zw = unpack2x16snorm(sourceAttributes[offset + 1u]);
  let direction = normalize((matrix * vec4f(xy, zw.x, 0.0)).xyz);
  attributes[offset] = pack2x16snorm(direction.xy);
  attributes[offset + 1u] = pack2x16snorm(vec2f(direction.z, zw.y));
}
