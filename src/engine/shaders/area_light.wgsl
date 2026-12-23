// 矩形面光：漫反射用解析的多边形积分，高光取反射线上最近的点代替整块面。
#include "engine/shaders/math.wgsl"
#include "engine/shaders/lights.wgsl"

struct AreaSample {
  // 已除以 π 的辐照度系数，乘亮度得到白色漫反射的出射
  diffuse: f32,
  // 高光用的代表方向
  specularDirection: vec3f,
  // 光源对表面张开的半角，用来加宽高光
  angularRadius: f32,
}

fn sampleRectLight(light: Light, position: vec3f, normal: vec3f, reflection: vec3f) -> AreaSample {
  let up = cross(light.right, light.direction);
  let x = light.right * light.halfWidth;
  let y = up * light.halfHeight;
  let center = light.position - position;
  let corners = array(normalize(center - x - y), normalize(center + x - y), normalize(center + x + y), normalize(center - x + y));
  var flux = vec3f(0.0);
  for (var i = 0u; i < 4u; i++) {
    flux += edgeIntegral(corners[i], corners[(i + 1u) % 4u]);
  }
  let magnitude = length(flux);
  // 部分落到地平线以下时的近似（Hill）
  let cosine = abs(dot(flux, normal)) / max(magnitude, 1e-5) * sign(dot(center, normal));
  let formFactor = max((magnitude * magnitude + cosine * magnitude) / (magnitude + 1.0), 0.0);
  let facing = step(0.0, dot(-center, light.direction));

  // 反射线与灯面的交点，夹到矩形范围里
  let denominator = dot(reflection, light.direction);
  let t = select(1e4, dot(center, light.direction) / denominator, abs(denominator) > 1e-4);
  let hit = reflection * max(t, 0.0) - center;
  let nearest = center
    + light.right * clamp(dot(hit, light.right), -light.halfWidth, light.halfWidth)
    + up * clamp(dot(hit, up), -light.halfHeight, light.halfHeight);
  let size = sqrt(light.halfWidth * light.halfHeight);
  return AreaSample(formFactor * facing, normalize(nearest), size / max(length(center), 0.01));
}

fn edgeIntegral(a: vec3f, b: vec3f) -> vec3f {
  let cosine = clamp(dot(a, b), -0.9999, 0.9999);
  let theta = acos(cosine);
  return cross(a, b) * (theta / sin(theta)) / (2.0 * PI);
}
