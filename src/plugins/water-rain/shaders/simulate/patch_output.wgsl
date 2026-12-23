// 波纹图案的输出格式。
@group(1) @binding(0) var output: texture_storage_2d<rgba16float, write>;

struct Wavelet {
  height: f32,
  slope: vec2f,
}

fn storeWavelet(pixel: vec2u, wavelet: Wavelet) {
  textureStore(output, pixel, vec4f(wavelet.height, wavelet.slope, dot(wavelet.slope, wavelet.slope)));
}

/** 只随半径变化的形状：给出高度和它对半径的导数。 */
fn radialWavelet(offset: vec2f, radius: f32, height: f32, derivative: f32) -> Wavelet {
  return Wavelet(height, offset / max(radius, 1e-5) * derivative);
}

fn addWavelet(a: Wavelet, b: Wavelet) -> Wavelet {
  return Wavelet(a.height + b.height, a.slope + b.slope);
}
