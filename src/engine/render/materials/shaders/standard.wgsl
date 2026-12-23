// 通用材质：贴图加参数，glTF 自带材质也用它。
#include "engine/shaders/surface.wgsl"

struct MaterialParams {
  baseColor: vec3f,
  opacity: f32,
  // 尼特
  emissive: vec3f,
  roughness: f32,
  metallic: f32,
  normalStrength: f32,
  // 含义随着色模型变
  shadingParam: f32,
  shadingModel: u32,
}

@group(2) @binding(0) var<uniform> material: MaterialParams;
@group(2) @binding(1) var baseColorMap: texture_2d<f32>;
@group(2) @binding(2) var normalMap: texture_2d<f32>;
// r 遮蔽，g 粗糙度，b 金属度
@group(2) @binding(3) var ormMap: texture_2d<f32>;
@group(2) @binding(4) var emissiveMap: texture_2d<f32>;

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let base = textureSample(baseColorMap, anisotropicRepeat, input.uv);
  let orm = textureSample(ormMap, anisotropicRepeat, input.uv).rgb;
  let normal = textureSample(normalMap, anisotropicRepeat, input.uv).xyz;
  let emissive = textureSample(emissiveMap, anisotropicRepeat, input.uv).rgb;

  var surface = defaultSurface(input);
  surface.albedo = base.rgb * material.baseColor * input.color.rgb;
  surface.opacity = base.a * material.opacity * input.color.a;
  surface.occlusion = orm.r;
  surface.roughness = clamp(orm.g * material.roughness, 0.03, 1.0);
  surface.metallic = orm.b * material.metallic;
  surface.normal = applyNormalMap(input, normal, material.normalStrength);
  surface.emissive = emissive * material.emissive;
  surface.shadingModel = material.shadingModel;
  surface.param = material.shadingParam;
  return surface;
}
