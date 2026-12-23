// 采样可平铺贴图的几种方式。全部用显式梯度，所以可以放心写在分支里。
#include "plugins/materials/shaders/lib/site.wgsl"

// 顺着 UV 铺，tile 是一张贴图多少米。贴图里竖着的纹理（木纹、拉丝）落在网格的 U 方向上。
fn sampleAlongUv(map: texture_2d<f32>, site: Site, tile: f32) -> vec4f {
  let uv = site.uv.yx / tile + site.shift;
  return textureSampleGrad(map, anisotropicRepeat, uv, site.uvDx.yx / tile, site.uvDy.yx / tile);
}

// 顺着 UV 的长边拉长 stretch 倍：木头、皮革这类有走向的料，斑驳也顺着走。
fn sampleAlongGrain(map: texture_2d<f32>, site: Site, tile: f32, stretch: f32) -> vec4f {
  let scale = vec2f(tile, tile * stretch);
  let uv = site.uv.yx / scale + site.shift;
  return textureSampleGrad(map, anisotropicRepeat, uv, site.uvDx.yx / scale, site.uvDy.yx / scale);
}

// 三面投影：不看 UV，跨过接缝也连续。
fn sampleSolid(map: texture_2d<f32>, site: Site, tile: f32) -> vec4f {
  var weights = pow(abs(site.normal), vec3f(6.0));
  weights /= weights.x + weights.y + weights.z;
  let p = site.position / tile + site.shift.xyx;
  let dx = site.positionDx / tile;
  let dy = site.positionDy / tile;
  var sum = vec4f(0.0);
  var total = 0.0;
  if (weights.x > 0.02) {
    sum += weights.x * textureSampleGrad(map, anisotropicRepeat, p.zy + vec2f(0.37, 0.11), dx.zy, dy.zy);
    total += weights.x;
  }
  if (weights.y > 0.02) {
    sum += weights.y * textureSampleGrad(map, anisotropicRepeat, p.xz + vec2f(0.71, 0.53), dx.xz, dy.xz);
    total += weights.y;
  }
  if (weights.z > 0.02) {
    sum += weights.z * textureSampleGrad(map, anisotropicRepeat, p.xy, dx.xy, dy.xy);
    total += weights.z;
  }
  return sum / total;
}

// 顺着重力铺：贴图的 +V 永远朝下，从两个侧面投影。
fn sampleDownhill(map: texture_2d<f32>, site: Site, tile: f32) -> vec4f {
  let side = normalize(select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(site.up.x) > 0.7));
  let axisA = normalize(cross(side, site.up));
  let axisB = cross(site.up, axisA);
  var weightA = pow(abs(dot(site.normal, axisB)), 4.0) + 1e-4;
  let weightB = pow(abs(dot(site.normal, axisA)), 4.0) + 1e-4;
  weightA /= weightA + weightB;
  let toA = mat2x3f(axisA, -site.up);
  let toB = mat2x3f(axisB, -site.up);
  let dx = site.positionDx / tile;
  let dy = site.positionDy / tile;
  let p = site.position / tile + site.shift.xyx;
  var sum = vec4f(0.0);
  var total = 0.0;
  if (weightA > 0.02) {
    sum += weightA * textureSampleGrad(map, anisotropicRepeat, p * toA, dx * toA, dy * toA);
    total += weightA;
  }
  if (weightA < 0.98) {
    let offset = vec2f(0.43, 0.0);
    sum += (1.0 - weightA) * textureSampleGrad(map, anisotropicRepeat, p * toB + offset, dx * toB, dy * toB);
    total += 1.0 - weightA;
  }
  return sum / total;
}

// 盖住 amount 这么大面积的遮罩。signal 必须是拉平过直方图的噪声（grunge、flow 的前两个通道）。
// 图案比像素还小时直接返回平均覆盖率：远处颜色不变，也不闪。
fn coverage(signal: f32, amount: f32, softness: f32, featureSize: f32, site: Site) -> f32 {
  let share = saturate(amount);
  if (share <= 0.0) {
    return 0.0;
  }
  let soft = clamp(softness, 1e-4, max(1e-4, min(share, 1.0 - share)));
  let near = smoothstep(1.0 - share - soft, 1.0 - share + soft, signal);
  return mix(near, share, smoothstep(0.25, 1.5, site.footprint / featureSize));
}
