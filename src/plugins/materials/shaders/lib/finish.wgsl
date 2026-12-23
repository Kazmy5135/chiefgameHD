// 「成色」：一层层叠出来的表面，最后换成引擎的 Surface。Surface 只在这里写。
#include "plugins/materials/shaders/lib/relief.wgsl"

struct Finish {
  albedo: vec3f,
  roughness: f32,
  metallic: f32,
  // 起伏自己挡住的光，和模型烘的遮蔽相乘。
  cavity: f32,
  // 尼特。
  emissive: vec3f,
  // 世界空间里法线要让开的方向，和缩小后看不见的那部分坡度的方差。
  bend: vec3f,
  slopeVariance: f32,
}

// 一层涂在上面的东西。
struct Coat {
  albedo: vec3f,
  roughness: f32,
  metallic: f32,
}

fn bareFinish(albedo: vec3f, roughness: f32, metallic: f32) -> Finish {
  return Finish(albedo, roughness, metallic, 1.0, vec3f(0.0), vec3f(0.0), 0.0);
}

fn applyRelief(finish: Finish, relief: Relief, strength: f32, cavityDepth: f32) -> Finish {
  var result = finish;
  result.bend += relief.bend * strength;
  result.slopeVariance += relief.variance * strength * strength;
  result.cavity *= 1.0 - cavityDepth * (1.0 - smoothstep(0.0, 0.55, relief.height));
  return result;
}

// fill 是这层有多厚：1 把底下的起伏填平，0 只是染色。
fn applyCoat(finish: Finish, coat: Coat, weight: f32, fill: f32) -> Finish {
  var result = finish;
  result.albedo = mix(finish.albedo, coat.albedo, weight);
  result.roughness = mix(finish.roughness, coat.roughness, weight);
  result.metallic = mix(finish.metallic, coat.metallic, weight);
  result.bend *= 1.0 - weight * fill;
  result.slopeVariance *= 1.0 - weight * fill;
  return result;
}

fn finishSurface(input: SurfaceInput, site: Site, finish: Finish) -> Surface {
  var surface = defaultSurface(input);
  surface.albedo = clamp(finish.albedo, vec3f(0.004), vec3f(0.95));
  surface.normal = normalize(site.worldNormal - finish.bend);
  surface.roughness = roughnessWithVariance(finish.roughness, finish.slopeVariance);
  surface.metallic = saturate(finish.metallic);
  surface.occlusion = site.openness * finish.cavity;
  surface.emissive = finish.emissive;
  return surface;
}

fn withShading(surface: Surface, model: u32, param: f32) -> Surface {
  var result = surface;
  result.shadingModel = model;
  result.param = saturate(param);
  return result;
}
