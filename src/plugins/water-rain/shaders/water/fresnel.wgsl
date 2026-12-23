/** 空气进水的反射率。variance 是像素内的坡度方差：水越碎，掠射时越反射不满（Bruneton 2010 的拟合）。 */
fn waterFresnel(cosine: f32, refractiveIndex: f32, variance: f32) -> f32 {
  let ratio = (refractiveIndex - 1.0) / (refractiveIndex + 1.0);
  let base = ratio * ratio;
  let sigma = sqrt(variance);
  let grazing = pow(1.0 - clamp(cosine, 0.0, 1.0), 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * pow(sigma, 1.5));
  return base + (1.0 - base) * grazing;
}
