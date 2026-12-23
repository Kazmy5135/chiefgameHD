// 可平铺的波纹图案，每帧由 simulate/patch_*.wgsl 重画，各级 mip 是平均值。
// 前三层存（高度，坡度 x，坡度 z，坡度平方）。远处看不清单个波纹时，
// 「坡度平方的平均 - 平均坡度的平方」就是被抹掉的起伏，用来加粗糙度，所以远近亮度一致。
#include "engine/shaders/frame.wgsl"

const LAYER_RINGS = 0;
const LAYER_SWELL = 1;
const LAYER_BOIL = 2;
/** r 气泡，g 浮沫。 */
const LAYER_COVER = 3;

@group(1) @binding(181) var waterPatches: texture_2d_array<f32>;

struct Ripples {
  height: f32,
  slope: vec2f,
  /** 小于一个像素的坡度起伏的方差。 */
  variance: f32,
}

/** 一个像素在水平面上盖住多大。在片元入口的最外层用 dpdx/dpdy 求好再传进来。 */
struct Footprint {
  dx: vec2f,
  dy: vec2f,
}

fn unpackRipples(texel: vec4f, strength: f32) -> Ripples {
  let variance = max(texel.w - dot(texel.yz, texel.yz), 0.0);
  return Ripples(texel.x * strength, texel.yz * strength, variance * strength * strength);
}

fn addRipples(a: Ripples, b: Ripples) -> Ripples {
  return Ripples(a.height + b.height, a.slope + b.slope, a.variance + b.variance);
}

fn samplePatch(layer: i32, position: vec2f, tile: f32, footprint: Footprint) -> vec4f {
  return textureSampleGrad(
    waterPatches, anisotropicRepeat, position / tile, layer, footprint.dx / tile, footprint.dy / tile);
}

fn sampleRipples(layer: i32, position: vec2f, tile: f32, footprint: Footprint, strength: f32) -> Ripples {
  return unpackRipples(samplePatch(layer, position, tile, footprint), strength);
}

/** 转个角度再取一次，和原样的叠在一起就看不出重复。两份各自独立，方差直接相加。 */
fn sampleRotatedRipples(layer: i32, position: vec2f, tile: f32, footprint: Footprint, strength: f32) -> Ripples {
  let rotation = mat2x2f(0.7986, 0.6018, -0.6018, 0.7986); // 37 度
  let turned = Footprint(rotation * footprint.dx, rotation * footprint.dy);
  var ripples = sampleRipples(layer, rotation * position + vec2f(3.7, 1.9), tile, turned, strength);
  ripples.slope = ripples.slope * rotation; // 乘在左边等于转回去
  return ripples;
}
