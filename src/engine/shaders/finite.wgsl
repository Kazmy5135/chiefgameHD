// 着色器编译器可以当作没有非数，拿大小去比靠不住，所以看指数位是不是全满
fn isFiniteNumber(value: f32) -> bool {
  return (bitcast<u32>(value) & 0x7f800000u) != 0x7f800000u;
}

fn isFiniteColor(color: vec3f) -> bool {
  return isFiniteNumber(color.r) && isFiniteNumber(color.g) && isFiniteNumber(color.b);
}
