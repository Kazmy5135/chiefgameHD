// 光追场景在显存里的格式，说明见 trace/format.ts，两边必须一致。占用组 1 的 40–43 号绑定。
#include "engine/shaders/octahedral.wgsl"
struct BvhNode {
  leftMin: vec3f,
  left: u32,
  leftMax: vec3f,
  right: u32,
  rightMin: vec3f,
  rightMax: vec3f,
}

// 坐标存成整数位，因为同一个 vec4 里还装着法线；浮点搬运可能改动非数的位
struct TraceTriangle {
  origin: vec4u,
  edge1: vec4u,
  edge2: vec4u,
}

struct TraceInstance {
  // 世界到物体，三行
  toObject: array<vec4f, 3>,
  root: u32,
  materialBase: u32,
}

struct TraceMaterial {
  albedo: vec3f,
  roughness: f32,
  // 尼特
  emissive: vec3f,
  metallic: f32,
  // 漫反射全局光照里自发光算几成；旁边另外摆了灯的为 0，免得算两遍
  indirectEmission: f32,
}

@group(1) @binding(40) var<storage, read> traceNodes: array<BvhNode>;
@group(1) @binding(41) var<storage, read> traceTriangles: array<TraceTriangle>;
@group(1) @binding(42) var<storage, read> traceInstances: array<TraceInstance>;
@group(1) @binding(43) var<storage, read> traceMaterials: array<TraceMaterial>;

const TRACE_LEAF_BIT = 0x80000000u;
const TRACE_STACK_SIZE = 48;
const TRIANGLE_CLOSED = 1u;

fn leafFirst(reference: u32) -> u32 {
  return reference & 0x0fffffffu;
}

fn leafCount(reference: u32) -> u32 {
  return ((reference >> 28u) & 7u) + 1u;
}

// 低 24 位是每轴 12 位的八面体法线
fn unpackTraceNormal(word: u32) -> vec3f {
  let encoded = vec2f(vec2u(word, word >> 12u) & vec2u(4095u)) / 4095.0 * 2.0 - 1.0;
  return octahedralDecode(encoded);
}
