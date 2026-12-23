#include "engine/shaders/surface.wgsl"

const WATER_FILM_ROUGHNESS = 0.08;
const WATER_FILM_F0 = 0.02;

// 光照计算需要的全部表面信息；延迟和前向都先凑出它
struct ShadingPoint {
  position: vec3f,
  viewDepth: f32,
  normal: vec3f,
  roughness: f32,
  view: vec3f,
  metallic: f32,
  albedo: vec3f,
  occlusion: f32,
  pixel: vec2f,
  uv: vec2f,
  param: f32,
  shadingModel: u32,
}

fn diffuseColor(point: ShadingPoint) -> vec3f {
  return point.albedo * (1.0 - point.metallic);
}

fn specularF0(point: ShadingPoint) -> vec3f {
  return mix(vec3f(0.04), point.albedo, point.metallic);
}

// 表面有没有水膜：0 没有，1 盖满
fn waterFilm(point: ShadingPoint) -> f32 {
  return select(0.0, point.param, point.shadingModel == SHADING_STANDARD);
}

// 算反射时该用的粗糙度：有水膜就按水膜来。金属的反射几乎全来自底下的金属，水膜只占百分之二，仍按金属的算
fn reflectionRoughness(point: ShadingPoint) -> f32 {
  let film = waterFilm(point) * (1.0 - point.metallic);
  return mix(point.roughness, min(point.roughness, WATER_FILM_ROUGHNESS), film);
}
