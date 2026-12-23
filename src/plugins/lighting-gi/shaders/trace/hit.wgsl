// 由命中结果还原表面：位置、法线、材质。
#include "plugins/lighting-gi/shaders/trace/traverse.wgsl"

struct HitSurface {
  position: vec3f,
  // 朝向光线来的一侧
  normal: vec3f,
  // 三角形本身的朝向，用来把下一条光线的起点推离表面
  faceNormal: vec3f,
  albedo: vec3f,
  roughness: f32,
  metallic: f32,
  // 尼特
  emissive: vec3f,
  indirectEmission: f32,
  // 从实心体里面打到了背面，这条光线的起点在物体内部
  isInsideSolid: bool,
}

fn resolveHit(ray: TraceRay, hit: TraceHit) -> HitSurface {
  let triangle = traceTriangles[hit.triangle];
  let instance = traceInstances[hit.instance];
  let weights = vec3f(1.0 - hit.barycentric.x - hit.barycentric.y, hit.barycentric);
  let smoothNormal = unpackTraceNormal(triangle.origin.w) * weights.x
    + unpackTraceNormal(triangle.edge1.w) * weights.y
    + unpackTraceNormal(triangle.edge2.w) * weights.z;
  let winding = cross(bitcast<vec3f>(triangle.edge1.xyz), bitcast<vec3f>(triangle.edge2.xyz));
  // 镜像过的模型绕序会反，以建模的法线为准
  let outward = winding * sign(dot(winding, smoothNormal) + 1e-20);

  let face = normalToWorld(instance, outward);
  let isBack = dot(face, ray.direction) > 0.0;
  let side = select(1.0, -1.0, isBack);
  let material = traceMaterials[instance.materialBase + (triangle.origin.w >> 24u)];

  var surface: HitSurface;
  surface.position = ray.origin + ray.direction * hit.distance;
  surface.faceNormal = face * side;
  surface.normal = normalToWorld(instance, smoothNormal) * side;
  surface.albedo = material.albedo;
  surface.roughness = material.roughness;
  surface.metallic = material.metallic;
  surface.emissive = material.emissive;
  surface.indirectEmission = material.indirectEmission;
  surface.isInsideSolid = isBack && ((triangle.edge1.w >> 24u) & TRIANGLE_CLOSED) != 0u;
  return surface;
}

fn normalToWorld(instance: TraceInstance, normal: vec3f) -> vec3f {
  let rows = instance.toObject;
  return normalize(rows[0].xyz * normal.x + rows[1].xyz * normal.y + rows[2].xyz * normal.z);
}
