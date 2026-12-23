// 逐级求平均，生成下一级 mip。对颜色、坡度、坡度平方都成立。LAYERS 是数组层数。
// check: FORMAT=rgba16float LAYERS=4
// check: FORMAT=rgba8unorm LAYERS=1
@group(1) @binding(0) var source: texture_2d_array<f32>;
@group(1) @binding(1) var output: texture_storage_2d_array<FORMAT, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let last = textureDimensions(source) - 1u;
  for (var layer = 0; layer < LAYERS; layer++) {
    var sum = vec4f(0.0);
    for (var i = 0u; i < 4u; i++) {
      sum += textureLoad(source, min(id.xy * 2u + vec2u(i & 1u, i >> 1u), last), layer, 0);
    }
    textureStore(output, id.xy, layer, sum * 0.25);
  }
}
