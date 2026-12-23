// 每个汽团从六个方向收到的光，压成共享指数的 9 位颜色。
struct ParticleLight {
  axes: array<u32, 6>,
}

const AXIS_RIGHT = 0u;
const AXIS_LEFT = 1u;
const AXIS_UP = 2u;
const AXIS_DOWN = 3u;
const AXIS_FRONT = 4u;
const AXIS_BACK = 5u;

// rgb9e5：三个 9 位尾数共用一个指数
fn packSharedExponent(color: vec3f) -> u32 {
  let clamped = clamp(color, vec3f(0.0), vec3f(65408.0));
  let brightest = max(max(clamped.r, clamped.g), max(clamped.b, 1.6e-5));
  let exponent = max(-16.0, floor(log2(brightest))) + 1.0;
  let mantissa = vec3u(min(clamped * exp2(9.0 - exponent) + 0.5, vec3f(511.0)));
  return mantissa.r | (mantissa.g << 9u) | (mantissa.b << 18u) | (u32(exponent + 15.0) << 27u);
}

fn unpackSharedExponent(packed: u32) -> vec3f {
  let mantissa = vec3f(vec3u(packed, packed >> 9u, packed >> 18u) & vec3u(511u));
  return mantissa * exp2(f32(packed >> 27u) - 15.0 - 9.0);
}
