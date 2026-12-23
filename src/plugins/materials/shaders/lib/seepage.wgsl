// 渗水：这个像素上方不远处有没有接缝或铆钉。有的话锈水会从那里淌到这里。
// 只有带烘焙贴图的模型看得到「上方」；没有的返回 0。
#include "plugins/materials/shaders/lib/site.wgsl"

// 近处一段浓、远处一段淡，单位米。每段用一次拉长的各向异性采样，等于沿着这一段求平均。
const NEAR_REACH = vec2f(0.03, 0.27);
const FAR_REACH = vec2f(0.27, 0.8);
const DRIP_WIDTH = 0.03;

// 在着色器最外层调用：里面要取导数。
fn seepageAbove(input: SurfaceInput, site: Site) -> f32 {
#if BAKED
  let atlasDx = dpdx(input.atlasUv);
  let atlasDy = dpdy(input.atlasUv);
  let uphill = site.up - site.normal * facingUp(site);
  let sideways = cross(site.normal, uphill);
  let up = atlasStep(site, uphill, atlasDx, atlasDy);
  let side = atlasStep(site, sideways, atlasDx, atlasDy) * DRIP_WIDTH;
  return saturate(sourceAlong(input.atlasUv, up, side, NEAR_REACH) + 0.55 * sourceAlong(input.atlasUv, up, side, FAR_REACH));
#else
  return 0.0;
#endif
}

#if BAKED
// 沿物体空间里的一个方向走 1 米，图集 UV 走多少。
fn atlasStep(site: Site, direction: vec3f, atlasDx: vec2f, atlasDy: vec2f) -> vec2f {
  let xx = dot(site.positionDx, site.positionDx);
  let xy = dot(site.positionDx, site.positionDy);
  let yy = dot(site.positionDy, site.positionDy);
  let area = xx * yy - xy * xy;
  if (area <= 1e-6 * xx * yy) {
    return vec2f(0.0);
  }
  let alongX = dot(direction, site.positionDx);
  let alongY = dot(direction, site.positionDy);
  return (atlasDx * (alongX * yy - alongY * xy) + atlasDy * (alongY * xx - alongX * xy)) / area;
}

fn sourceAlong(atlasUv: vec2f, up: vec2f, side: vec2f, reach: vec2f) -> f32 {
  let middle = atlasUv + up * (reach.x + reach.y) * 0.5;
  let masks = textureSampleGrad(bakedMaskMap, anisotropicRepeat, middle, up * (reach.y - reach.x), side);
  let seam = saturate(0.96 - masks.r * 2.0);
  return 3.5 * (seam + masks.a);
}
#endif
