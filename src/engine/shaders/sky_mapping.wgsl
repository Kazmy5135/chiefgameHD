// 上半球和正方形贴图互换：八面体的上半边转 45 度铺满，地平线正好是四条边。

fn skyUvFromDirection(direction: vec3f) -> vec2f {
  let p = direction.xz / (abs(direction.x) + abs(direction.y) + abs(direction.z));
  return vec2f(p.x + p.y, p.x - p.y) * 0.5 + 0.5;
}

fn directionFromSkyUv(uv: vec2f) -> vec3f {
  let q = uv * 2.0 - 1.0;
  let p = vec2f(q.x + q.y, q.x - q.y) * 0.5;
  return normalize(vec3f(p.x, 1.0 - abs(p.x) - abs(p.y), p.y));
}
