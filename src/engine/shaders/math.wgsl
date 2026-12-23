const PI = 3.14159265359;

fn pow5(value: f32) -> f32 {
  let squared = value * value;
  return squared * squared * value;
}

// 从 fromLow–fromHigh 换算到 0–1，两头夹住；fromLow 可以大于 fromHigh
fn remap(value: f32, fromLow: f32, fromHigh: f32) -> f32 {
  return saturate((value - fromLow) / (fromHigh - fromLow));
}

// 以 normal 为 z 轴的正交基，无分支，处处连续到只剩一个点
fn orthonormalBasis(normal: vec3f) -> mat3x3f {
  let s = select(-1.0, 1.0, normal.z >= 0.0);
  let a = -1.0 / (s + normal.z);
  let b = normal.x * normal.y * a;
  return mat3x3f(
    vec3f(1.0 + s * normal.x * normal.x * a, s * b, -s * normal.x),
    vec3f(b, s + normal.y * normal.y * a, -normal.y),
    normal,
  );
}
