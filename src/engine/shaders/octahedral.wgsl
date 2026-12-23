// 单位向量和 [-1, 1]² 之间的八面体映射
fn octahedralEncode(direction: vec3f) -> vec2f {
  let p = direction.xy / (abs(direction.x) + abs(direction.y) + abs(direction.z));
  let folded = (1.0 - abs(p.yx)) * select(vec2f(-1.0), vec2f(1.0), p >= vec2f(0.0));
  return select(folded, p, direction.z >= 0.0);
}

fn octahedralDecode(encoded: vec2f) -> vec3f {
  var direction = vec3f(encoded, 1.0 - abs(encoded.x) - abs(encoded.y));
  let fold = saturate(-direction.z);
  direction = vec3f(direction.xy - select(vec2f(-fold), vec2f(fold), direction.xy >= vec2f(0.0)), direction.z);
  return normalize(direction);
}
