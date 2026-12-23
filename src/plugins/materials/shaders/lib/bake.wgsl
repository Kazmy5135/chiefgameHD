// 模型带来的遮罩。没有贴图时读顶点色；带烘焙贴图（BAKED）时同样四个通道改从贴图读，精确到像素。
#include "engine/shaders/surface.wgsl"

struct Bake {
  // 大形起伏让法线在切线空间倒向哪边。
  tilt: vec2f,
  // 曲率、遮蔽、部位、邻近，含义见 content/materials/README.md 第 2 节。
  masks: vec4f,
  // 跟着摆放变的两项：每块料的随机数、离水线多近。几百块料共用一份贴图，所以始终来自顶点。
  piece: f32,
  waterline: f32,
}

// 模型没烘顶点色时引擎给全白，按约定当成中性值。
const NEUTRAL_MASKS = vec4f(0.5, 1.0, 0.0, 0.0);

#if BAKED
@group(2) @binding(8) var bakedNormalMap: texture_2d<f32>;
@group(2) @binding(9) var bakedMaskMap: texture_2d<f32>;
#endif

fn readBake(input: SurfaceInput) -> Bake {
  let vertexMasks = select(saturate(input.color), NEUTRAL_MASKS, all(input.color > vec4f(0.98)));
#if BAKED
  let form = textureSample(bakedNormalMap, anisotropicRepeat, input.atlasUv);
  let masks = textureSample(bakedMaskMap, anisotropicRepeat, input.atlasUv);
  return Bake((form.rg * 255.0 - 128.0) / 127.0, masks, vertexMasks.b, vertexMasks.a);
#else
  return Bake(vec2f(0.0), vertexMasks, vertexMasks.b, vertexMasks.a);
#endif
}
