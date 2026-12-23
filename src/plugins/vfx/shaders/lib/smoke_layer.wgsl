// 汽单独画在一张缩小的图上，这里是它的约定。
const FARTHEST = 10000.0;
// 汽团自己有厚度，深度分布至少这么宽（对数）
const SMOKE_SPREAD = 0.05;

struct SmokeLayer {
  // rgb：汽自己的亮度，已预曝光；a：身后透过来多少
  @location(0) color: vec4f,
  // 光学厚度，以及它乘上对数深度、对数深度平方之和
  @location(1) moments: vec4f,
}

// 两张图共用一种混合：颜色从后往前叠；moments 的 a 恒为 0，于是只累加
fn smokeLayer(radiance: vec3f, alpha: f32, viewDepth: f32) -> SmokeLayer {
  let thickness = -log(1.0 - min(alpha, 0.995));
  let position = log(max(viewDepth, 1e-2));
  return SmokeLayer(vec4f(radiance * alpha, alpha), vec4f(thickness * vec3f(1.0, position, position * position), 0.0));
}

// 站在 viewDepth 处的东西，隔着前面的汽还看得见多少。把汽沿深度的分布当成一个钟形
fn transmittanceBefore(viewDepth: f32, moments: vec3f) -> f32 {
  if (moments.x < 1e-3) {
    return 1.0;
  }
  let mean = moments.y / moments.x;
  let variance = max(moments.z / moments.x - mean * mean, 0.0);
  let offset = (log(max(viewDepth, 1e-2)) - mean) / sqrt(variance + SMOKE_SPREAD * SMOKE_SPREAD);
  let inFront = 1.0 / (1.0 + exp(-1.7 * offset));
  return exp(-moments.x * inFront);
}
