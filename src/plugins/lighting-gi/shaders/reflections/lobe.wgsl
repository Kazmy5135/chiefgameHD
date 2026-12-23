// 反射波瓣：按可见法线分布抽方向，以及对应的概率密度。
#include "engine/shaders/brdf.wgsl"

// 完全的镜面没法做重要性采样，留一点点宽度
const NARROWEST_ALPHA = 1e-3;

struct LobeSample {
  direction: vec3f,
  density: f32,
}

// 球冠法（Dupuy 2023）：在半球拉伸后的空间里直接抽微表面法线。
// random.x 缩小时偏向波瓣中心，用很小的偏差换掉大部分噪点
fn sampleReflection(view: vec3f, normal: vec3f, alpha: f32, random: vec2f) -> LobeSample {
  let basis = orthonormalBasis(normal);
  let local = view * basis;
  let stretched = normalize(vec3f(local.xy * alpha, local.z));
  let angle = 2.0 * PI * random.y;
  let z = 1.0 - random.x * (1.0 + stretched.z);
  let radius = sqrt(saturate(1.0 - z * z));
  let halfStretched = vec3f(radius * cos(angle), radius * sin(angle), z) + stretched;
  let halfway = normalize(vec3f(halfStretched.xy * alpha, max(halfStretched.z, 1e-5)));
  var direction = basis * reflect(-local, halfway);
  // 掠射时可能射进表面里，翻回来
  direction -= normal * min(0.0, dot(direction, normal)) * 2.0;
  return LobeSample(direction, reflectionDensity(view, normal, direction, alpha));
}

fn reflectionDensity(view: vec3f, normal: vec3f, direction: vec3f, alpha: f32) -> f32 {
  let halfway = normalize(view + direction);
  let nDotV = max(dot(normal, view), 1e-3);
  let a2 = alpha * alpha;
  let masking = 2.0 / (nDotV + sqrt(a2 + (1.0 - a2) * nDotV * nDotV));
  return distributionGgx(saturate(dot(normal, halfway)), alpha) * masking * 0.25;
}

// 这条光线对某个像素的波瓣贡献多少（BRDF × 余弦，不含菲涅尔）
fn reflectionResponse(view: vec3f, normal: vec3f, direction: vec3f, alpha: f32) -> f32 {
  let nDotL = dot(normal, direction);
  if (nDotL <= 0.0) {
    return 0.0;
  }
  let halfway = normalize(view + direction);
  let nDotV = max(dot(normal, view), 1e-3);
  return distributionGgx(saturate(dot(normal, halfway)), alpha) * visibilitySmith(nDotV, nDotL, alpha) * nDotL;
}
