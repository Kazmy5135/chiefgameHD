// 场景网格的顶点阶段，三种场景 pass 共用。组 3 是实例数据。
#include "engine/shaders/surface.wgsl"

struct Instance {
  world: mat4x4f,
  previousWorld: mat4x4f,
  seed: f32,
}

@group(3) @binding(0) var<storage, read> instances: array<Instance>;
// 每个视角剔除后留下的实例编号；draw 的 firstInstance 指向其中一段
@group(3) @binding(1) var<storage, read> visibleInstances: array<u32>;

struct MeshAttributes {
  @builtin(instance_index) instanceIndex: u32,
  @location(0) position: vec3f,
  @location(1) normal: vec4f,
  @location(2) tangent: vec4f,
  @location(3) uv: vec2f,
  @location(4) color: vec4f,
  @location(5) previousPosition: vec3f,
}

struct MeshVarying {
  @builtin(position) position: vec4f,
  @location(0) worldPosition: vec3f,
  @location(1) localPosition: vec3f,
  @location(2) localNormal: vec3f,
  @location(3) worldNormal: vec3f,
  @location(4) worldTangent: vec4f,
  @location(5) uv: vec2f,
  @location(6) color: vec4f,
  // 不带抖动的本帧和上一帧裁剪坐标（xyw），算运动矢量
  @location(7) currentClip: vec3f,
  @location(8) previousClip: vec3f,
  @location(9) @interpolate(flat) seed: f32,
}

// 法线用余子式变换，非等比缩放和镜像也正确
fn transformNormal(world: mat4x4f, normal: vec3f) -> vec3f {
  let x = world[0].xyz;
  let y = world[1].xyz;
  let z = world[2].xyz;
  return cross(y, z) * normal.x + cross(z, x) * normal.y + cross(x, y) * normal.z;
}

fn transformMesh(vertex: MeshAttributes) -> MeshVarying {
  let instance = instances[visibleInstances[vertex.instanceIndex]];
  let world = instance.world * vec4f(vertex.position, 1.0);
  let previousWorld = instance.previousWorld * vec4f(vertex.previousPosition, 1.0);

  var out: MeshVarying;
  out.position = frame.viewProjection * world;
  out.worldPosition = world.xyz;
  out.localPosition = vertex.position;
  out.localNormal = vertex.normal.xyz;
  out.worldNormal = transformNormal(instance.world, vertex.normal.xyz);
  out.worldTangent = vec4f((instance.world * vec4f(vertex.tangent.xyz, 0.0)).xyz, vertex.tangent.w);
  out.uv = vertex.uv;
  out.color = vertex.color;
  out.currentClip = (frame.stableViewProjection * world).xyw;
  out.previousClip = (frame.previousViewProjection * previousWorld).xyw;
  out.seed = instance.seed;
  return out;
}

fn surfaceInput(in: MeshVarying, isFront: bool) -> SurfaceInput {
  let facing = select(-1.0, 1.0, isFront);
  let toCamera = frame.cameraPosition - in.worldPosition;
  let footprint = max(length(dpdx(in.localPosition)), length(dpdy(in.localPosition)));
  return SurfaceInput(
    in.worldPosition,
    in.localPosition,
    normalize(in.localNormal),
    normalize(in.worldNormal) * facing,
    in.worldTangent,
    in.uv,
    in.color,
    normalize(toCamera),
    footprint,
    in.seed,
  );
}
