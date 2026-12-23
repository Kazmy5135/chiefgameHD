// 场景网格的顶点阶段，三种场景 pass 共用。组 3 是实例数据。
#include "engine/shaders/surface.wgsl"

struct Instance {
  world: mat4x4f,
  previousWorld: mat4x4f,
  params: vec4f,
  seed: f32,
  flags: u32,
}

const INSTANCE_SKINNED = 1u;
const INSTANCE_MOVING = 2u;
const INSTANCE_YIELDS_TO_HUNTER = 4u;
const INSTANCE_YIELDS_TO_LENS = 8u;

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
  // 蒙皮之前的，动画怎么摆都不变
  @location(6) restPosition: vec3f,
  @location(7) restNormal: vec4f,
  @location(8) atlasUv: vec2f,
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
  @location(10) @interpolate(flat) flags: u32,
  @location(11) @interpolate(flat) instanceParams: vec4f,
  @location(12) @interpolate(flat) localUp: vec3f,
  @location(13) atlasUv: vec2f,
}

// 法线用余子式变换，非等比缩放和镜像也正确
fn transformNormal(world: mat4x4f, normal: vec3f) -> vec3f {
  let x = world[0].xyz;
  let y = world[1].xyz;
  let z = world[2].xyz;
  return cross(y, z) * normal.x + cross(z, x) * normal.y + cross(x, y) * normal.z;
}

// 材质自己的位移。本帧和上一帧走同一个函数，阴影、主画面、运动矢量就对得上
fn displaced(vertex: MeshAttributes, instance: Instance, world: vec4f, time: f32) -> vec4f {
#if DISPLACED
  let origin = instance.world[3].xyz;
  let input = DisplaceInput(world.xyz, vertex.restPosition, vertex.uv, vertex.color, origin, instance.seed, time);
  return vec4f(world.xyz + displace(input), 1.0);
#else
  return world;
#endif
}

fn transformMesh(vertex: MeshAttributes) -> MeshVarying {
  let instance = instances[visibleInstances[vertex.instanceIndex]];
  let world = displaced(vertex, instance, instance.world * vec4f(vertex.position, 1.0), frame.time);
  let previousWorld = displaced(
    vertex,
    instance,
    instance.previousWorld * vec4f(vertex.previousPosition, 1.0),
    frame.time - frame.deltaTime,
  );

  var out: MeshVarying;
  out.position = frame.viewProjection * world;
  out.worldPosition = world.xyz;
  out.localPosition = vertex.restPosition;
  out.localNormal = vertex.restNormal.xyz;
  out.worldNormal = transformNormal(instance.world, vertex.normal.xyz);
  out.worldTangent = vec4f((instance.world * vec4f(vertex.tangent.xyz, 0.0)).xyz, vertex.tangent.w);
  out.uv = vertex.uv;
  out.atlasUv = vertex.atlasUv;
  out.color = vertex.color;
  out.currentClip = (frame.stableViewProjection * world).xyw;
  out.previousClip = (frame.previousViewProjection * previousWorld).xyw;
  out.seed = instance.seed;
  out.flags = instance.flags;
  out.instanceParams = instance.params;
  let worldUp = vec3f(instance.world[0].y, instance.world[1].y, instance.world[2].y);
  let isSkinned = (instance.flags & INSTANCE_SKINNED) != 0u;
  out.localUp = select(normalize(worldUp), vec3f(0.0, 1.0, 0.0), isSkinned);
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
    in.localUp,
    normalize(in.worldNormal) * facing,
    in.worldTangent,
    in.uv,
    in.atlasUv,
    in.color,
    normalize(toCamera),
    footprint,
    in.seed,
    (in.flags & INSTANCE_MOVING) != 0u,
    in.instanceParams,
  );
}
