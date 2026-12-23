// 深度金字塔。FIRST 级直接拷贝深度，之后每级取上一级 2×2（奇数边 3×3）里最近的，即最大值。
// check: FIRST=true
// check: FIRST=false
#if FIRST
@group(1) @binding(0) var source: texture_depth_2d;
#else
@group(1) @binding(0) var source: texture_2d<f32>;
#endif
@group(1) @binding(1) var output: texture_storage_2d<r32float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
#if FIRST
  let nearest = textureLoad(source, id.xy, 0);
#else
  let size = textureDimensions(source);
  let extent = 2u + (size & vec2u(1u));
  var nearest = 0.0;
  for (var y = 0u; y < extent.y; y++) {
    for (var x = 0u; x < extent.x; x++) {
      nearest = max(nearest, textureLoad(source, min(id.xy * 2u + vec2u(x, y), size - 1u), 0).r);
    }
  }
#endif
  textureStore(output, id.xy, vec4f(nearest));
}
