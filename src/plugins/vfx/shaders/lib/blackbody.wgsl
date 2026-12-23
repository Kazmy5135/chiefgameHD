// 炽热物体的颜色和亮度。
#include "engine/shaders/math.wgsl"

// 开尔文 → 线性 Rec.709，亮度归一到 1。普朗克轨迹用 Krystek 的有理式，800–6000 K 够准
fn blackbodyColor(temperature: f32) -> vec3f {
  let t = clamp(temperature, 800.0, 6000.0);
  let t2 = t * t;
  let u = (0.860117757 + 1.54118254e-4 * t + 1.28641212e-7 * t2) / (1.0 + 8.42420235e-4 * t + 7.08145163e-7 * t2);
  let v = (0.317398726 + 4.22806245e-5 * t + 4.20481691e-8 * t2) / (1.0 - 2.89741816e-5 * t + 1.61456053e-7 * t2);
  let scale = 1.0 / (2.0 * u - 8.0 * v + 4.0);
  let x = 3.0 * u * scale;
  let y = 2.0 * v * scale;
  let xyz = vec3f(x / y, 1.0, (1.0 - x - y) / y);
  let rgb = vec3f(
    dot(xyz, vec3f(3.2404542, -1.5371385, -0.4985314)),
    dot(xyz, vec3f(-0.969266, 1.8760108, 0.041556)),
    dot(xyz, vec3f(0.0556434, -0.2040259, 1.0572252)),
  );
  return max(rgb, vec3f(0.0));
}

// 相对 reference 温度时的亮度。可见光部分随温度变化比总辐射陡得多（维恩近似，555 纳米）
fn blackbodyBrightness(temperature: f32, reference: f32) -> f32 {
  return exp(25900.0 * (1.0 / reference - 1.0 / max(temperature, 300.0)));
}
