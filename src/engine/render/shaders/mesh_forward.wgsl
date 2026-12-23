// 直接出颜色：半透明物和平面反射。用和延迟光照同一套着色。
// check: SURFACE_MODEL=engine/render/materials/shaders/standard.wgsl SHADOW_SAMPLES=4 ALPHA_MASK=true
// check: SURFACE_MODEL=engine/render/materials/shaders/standard.wgsl SHADOW_SAMPLES=4 ALPHA_MASK=false
// check: SURFACE_MODEL=plugins/materials/shaders/foliage.wgsl SHADOW_SAMPLES=4 ALPHA_MASK=false DISPLACED=true
// check: SURFACE_MODEL=engine/render/materials/shaders/standard.wgsl SHADOW_SAMPLES=4 ALPHA_MASK=false SEE_THROUGH=true
#include "engine/render/shaders/mesh_vertex.wgsl"
#include "engine/shaders/shading.wgsl"
#include "engine/shaders/indirect.wgsl"
#include "engine/shaders/fog.wgsl"
#include SURFACE_MODEL
#include SURFACE_WEATHER
#if SEE_THROUGH
#include "engine/render/shaders/see_through.wgsl"
#endif

@vertex
fn vertexMain(vertex: MeshAttributes) -> MeshVarying {
  return transformMesh(vertex);
}

@fragment
fn fragmentMain(in: MeshVarying, @builtin(front_facing) isFront: bool) -> @location(0) vec4f {
#if SEE_THROUGH
  if (isSeenThrough(in.worldPosition, in.position.xy, in.flags)) {
    discard;
  }
#endif
  let input = surfaceInput(in, isFront);
  let surface = applyWeather(evaluateSurface(input), input);
  let point = shadingPoint(in, input, surface);

  let diffuse = sampleSurfaceIrradiance(point.position, point.normal, point.normal) * diffuseColor(point);
  let reflected = reflect(-point.view, point.normal);
  let brdf = environmentBrdf(point.roughness, saturate(dot(point.normal, point.view)));
  let environment = sampleSurfaceIrradiance(point.position, point.normal, reflected);
  let specular = environment * (specularF0(point) * brdf.x + brdf.y);
  let color = shadeDirect(point) + (diffuse + specular) * point.occlusion + surface.emissive * frame.exposure;
  // 预乘透明度：高光不随透明度变淡，玻璃才有亮边
  let opacity = saturate(surface.opacity + brdf.y);
  return vec4f(applyFog(color, point.uv, point.viewDepth) * opacity, opacity);
}

fn shadingPoint(in: MeshVarying, input: SurfaceInput, surface: Surface) -> ShadingPoint {
  var point: ShadingPoint;
  point.pixel = in.position.xy;
  point.uv = in.position.xy * frame.inverseResolution;
  // 不从深度值反推：平面反射的近平面是斜的
  point.viewDepth = 1.0 / in.position.w;
  point.position = input.worldPosition;
  point.view = input.viewDirection;
  point.normal = surface.normal;
  point.albedo = surface.albedo;
  point.occlusion = surface.occlusion;
  point.roughness = surface.roughness;
  point.metallic = surface.metallic;
  point.param = surface.param;
  point.shadingModel = surface.shadingModel;
  return point;
}
