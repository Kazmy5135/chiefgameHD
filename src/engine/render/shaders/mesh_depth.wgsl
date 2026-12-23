// 只写深度。一般的材质只需要位置；镂空的要跑材质算透明度，自己会动的要跑材质算位移。
// check: SURFACE_MODEL=engine/render/materials/shaders/standard.wgsl SHADOW_SAMPLES=4 ALPHA_MASK=true
// check: SURFACE_MODEL=engine/render/materials/shaders/standard.wgsl SHADOW_SAMPLES=4 ALPHA_MASK=false
// check: SURFACE_MODEL=plugins/materials/shaders/foliage.wgsl SHADOW_SAMPLES=4 ALPHA_MASK=false DISPLACED=true
#include "engine/render/shaders/mesh_vertex.wgsl"

#if ALPHA_MASK
#include SURFACE_MODEL

@vertex
fn vertexMain(vertex: MeshAttributes) -> MeshVarying {
  return transformMesh(vertex);
}

@fragment
fn fragmentMain(in: MeshVarying, @builtin(front_facing) isFront: bool) {
  if (evaluateSurface(surfaceInput(in, isFront)).opacity < 0.5) {
    discard;
  }
}
#else
#if DISPLACED
#include SURFACE_MODEL

@vertex
fn vertexMain(vertex: MeshAttributes) -> @builtin(position) vec4f {
  return transformMesh(vertex).position;
}
#else
@vertex
fn vertexMain(
  @builtin(instance_index) instanceIndex: u32,
  @location(0) position: vec3f,
) -> @builtin(position) vec4f {
  return frame.viewProjection * instances[visibleInstances[instanceIndex]].world * vec4f(position, 1.0);
}
#endif
#endif
