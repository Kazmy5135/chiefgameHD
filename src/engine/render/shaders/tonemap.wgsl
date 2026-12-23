// 最后一步：泛光、调色、色调映射（AgX）、暗角、抖动，输出 sRGB 编码。
#include "engine/shaders/fullscreen.wgsl"
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/color.wgsl"
#include "engine/shaders/sampling.wgsl"

struct Params {
  bloom: f32,
  sharpen: f32,
  vignette: f32,
  contrast: f32,
  slope: vec3f,
  saturation: f32,
  offset: vec3f,
  power: vec3f,
}

@group(1) @binding(0) var<uniform> params: Params;
@group(1) @binding(1) var hdr: texture_2d<f32>;
@group(1) @binding(2) var bloom: texture_2d<f32>;

@fragment
fn fragmentMain(in: FullscreenVertex) -> @location(0) vec4f {
  let scene = sharpened(in.uv);
  let glow = textureSampleLevel(bloom, linearClamp, in.uv, 0.0).rgb;
  let light = mix(scene, glow, params.bloom) * vignette(in.uv);
  let dither = (interleavedGradientNoise(in.position.xy, frame.frameIndex) - 0.5) / 255.0;
  return vec4f(grade(agx(light)) + dither, 1.0);
}

fn vignette(uv: vec2f) -> f32 {
  let centered = uv * 2.0 - 1.0;
  let falloff = 1.0 - params.vignette * dot(centered, centered) * 0.5;
  return falloff * falloff;
}

// 只补回 TAA 损失的清晰度，按邻域夹住，不出白边
fn sharpened(uv: vec2f) -> vec3f {
  let texel = 1.0 / vec2f(textureDimensions(hdr));
  let center = textureSampleLevel(hdr, linearClamp, uv, 0.0).rgb;
  let a = textureSampleLevel(hdr, linearClamp, uv + vec2f(texel.x, 0.0), 0.0).rgb;
  let b = textureSampleLevel(hdr, linearClamp, uv - vec2f(texel.x, 0.0), 0.0).rgb;
  let c = textureSampleLevel(hdr, linearClamp, uv + vec2f(0.0, texel.y), 0.0).rgb;
  let d = textureSampleLevel(hdr, linearClamp, uv - vec2f(0.0, texel.y), 0.0).rgb;
  let low = min(center, min(min(a, b), min(c, d)));
  let high = max(center, max(max(a, b), max(c, d)));
  return clamp(center + (center * 4.0 - a - b - c - d) * params.sharpen * 0.25, low, high);
}

// AgX（Troy Sobotka），曲线用多项式拟合；高光自然褪色，暖光不会变成荧光黄
fn agx(color: vec3f) -> vec3f {
  let inset = mat3x3f(
    vec3f(0.842479062253094, 0.0423282422610123, 0.0423756549057051),
    vec3f(0.0784335999999992, 0.878468636469772, 0.0784336),
    vec3f(0.0792237451477643, 0.0791661274605434, 0.879142973793104),
  );
  let outset = mat3x3f(
    vec3f(1.19687900512017, -0.0528968517574562, -0.0529716355144438),
    vec3f(-0.0980208811401368, 1.15190312990417, -0.0980434501171241),
    vec3f(-0.0990297440797205, -0.0989611768448433, 1.15107367264116),
  );
  let encoded = saturate((log2(max(inset * color, vec3f(1e-10))) + 12.47393) / (4.026069 + 12.47393));
  let x2 = encoded * encoded;
  let x4 = x2 * x2;
  let curve = 15.5 * x4 * x2 - 40.14 * x4 * encoded + 31.96 * x4 - 6.868 * x2 * encoded + 0.4298 * x2
    + 0.1191 * encoded - 0.00232;
  return saturate(outset * curve);
}

// 在显示空间里调色：斜率、偏移、幂，再调对比和饱和
fn grade(color: vec3f) -> vec3f {
  let balanced = pow(max(color * params.slope + params.offset, vec3f(0.0)), params.power);
  let contrasted = (balanced - 0.4) * params.contrast + 0.4;
  return mix(vec3f(luminance(contrasted)), contrasted, params.saturation);
}
