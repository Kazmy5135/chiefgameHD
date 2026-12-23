// 整数哈希（PCG）。同样的输入在任何显卡上结果一致，截图才能重现。

fn hash2u(value: vec2u) -> vec2u {
  var v = value * 1664525u + 1013904223u;
  v.x += v.y * 1664525u;
  v.y += v.x * 1664525u;
  v ^= v >> vec2u(16u);
  v.x += v.y * 1664525u;
  v.y += v.x * 1664525u;
  return v ^ (v >> vec2u(16u));
}

fn unitFloat(bits: vec2u) -> vec2f {
  return vec2f(bits >> vec2u(8u)) / 16777216.0;
}

/** 两个 [0, 1) 的随机数。 */
fn random2(a: u32, b: u32) -> vec2f {
  return unitFloat(hash2u(vec2u(a, b)));
}

fn random4(a: u32, b: u32) -> vec4f {
  let first = hash2u(vec2u(a, b));
  return vec4f(unitFloat(first), unitFloat(hash2u(first)));
}

/** 按平铺格子取随机数：格子编号对 period 取模，图案首尾相接。 */
fn cellRandom(cell: vec2i, period: i32, seed: u32) -> vec4f {
  let wrapped = vec2u((cell % period + period) % period);
  return random4(wrapped.x + wrapped.y * u32(period), seed);
}
