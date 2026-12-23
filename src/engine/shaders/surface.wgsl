#include "engine/shaders/frame.wgsl"

const SHADING_STANDARD = 0u;
const SHADING_SUBSURFACE = 1u;
const SHADING_CLOTH = 2u;

// 材质能读到的几何信息
struct SurfaceInput {
  worldPosition: vec3f,
  // 物体空间，缩放之前；蒙皮网格是静止姿势的坐标。程序化图案用它，物体移动、骨骼动起来花纹都不会游
  localPosition: vec3f,
  localNormal: vec3f,
  // 世界的正上方换到物体空间：斜放的东西也知道哪边积灰、哪边往下淌。蒙皮网格固定是 (0, 1, 0)
  localUp: vec3f,
  // 世界空间，已按正反面翻好
  normal: vec3f,
  tangent: vec4f,
  uv: vec2f,
  // 第二套 UV，读模型自带的烘焙贴图用；模型没有时是 0
  atlasUv: vec2f,
  color: vec4f,
  // 从表面指向相机
  viewDirection: vec3f,
  // 一个像素在表面上盖住多少米，用来淡出高频图案
  footprint: f32,
  // 每个实例一个 0–1 随机数
  seed: f32,
  // 会移动或蒙皮的东西。在世界空间铺的花纹（积水、湿痕）要避开它们，否则会游
  isMoving: bool,
  // 实体上 InstanceParams 组件的值，没有就是 0；含义由材质模型定
  instanceParams: vec4f,
}

// 会自己动的材质（随风摆的草）能读到的顶点信息。材质模型登记时写 `displaces: true`，再给出
// `fn displace(input: DisplaceInput) -> vec3f`，返回顶点在世界空间挪多少米。
// 位移只能由这里的内容和 frame 里除 time 以外的量算：上一帧的位置是换个 time 再调一次得到的
struct DisplaceInput {
  worldPosition: vec3f,
  localPosition: vec3f,
  uv: vec2f,
  color: vec4f,
  // 物体原点的世界坐标
  origin: vec3f,
  // 每个实例一个 0–1 随机数
  seed: f32,
  // 秒
  time: f32,
}

struct Surface {
  albedo: vec3f,
  roughness: f32,
  // 世界空间
  normal: vec3f,
  metallic: f32,
  // 尼特
  emissive: vec3f,
  occlusion: f32,
  shadingModel: u32,
  // 含义随 shadingModel 变，见 docs/ARCHITECTURE.md 第 6 节
  param: f32,
  opacity: f32,
}

fn defaultSurface(input: SurfaceInput) -> Surface {
  return Surface(vec3f(0.5), 0.6, input.normal, 0.0, vec3f(0.0), 1.0, SHADING_STANDARD, 0.0, 1.0);
}

// 切线空间法线贴图，strength 1 为原样。z 由 xy 推出来：BC5 压缩的法线没有第三个分量
fn applyNormalMap(input: SurfaceInput, sampled: vec3f, strength: f32) -> vec3f {
  let slope = sampled.xy * 2.0 - 1.0;
  let local = vec3f(slope * strength, sqrt(saturate(1.0 - dot(slope, slope))));
  let tangent = normalize(input.tangent.xyz);
  let bitangent = cross(input.normal, tangent) * input.tangent.w;
  return normalize(tangent * local.x + bitangent * local.y + input.normal * local.z);
}

// 图案细到小于一个像素时淡出到 0；frequency 是每米多少个周期
fn detailVisibility(input: SurfaceInput, frequency: f32) -> f32 {
  return 1.0 - smoothstep(0.25, 0.7, input.footprint * frequency);
}

// 程序化凹凸。gradient 是高度（米）对 localPosition 的导数，用 fbmWithSlope 直接算出；
// 不要对高度本身取 dpdx：那样 2×2 像素共用一个值，斜纹会碎成点阵
fn applyHeightGradient(input: SurfaceInput, gradient: vec3f) -> vec3f {
  let slope = vec2f(dot(gradient, dpdx(input.localPosition)), dot(gradient, dpdy(input.localPosition)));
  return bendNormal(input, slope);
}

// 同上，gradient 是对 uv 的导数
fn applyHeightGradientUv(input: SurfaceInput, gradient: vec2f) -> vec3f {
  return bendNormal(input, vec2f(dot(gradient, dpdx(input.uv)), dot(gradient, dpdy(input.uv))));
}

// slope 是横、竖方向每个像素高度变化多少米
fn bendNormal(input: SurfaceInput, slope: vec2f) -> vec3f {
  let dx = dpdx(input.worldPosition);
  let dy = dpdy(input.worldPosition);
  let r1 = cross(dy, input.normal);
  let r2 = cross(input.normal, dx);
  let determinant = dot(dx, r1);
  let tilt = sign(determinant) * (slope.x * r1 + slope.y * r2);
  return normalize(abs(determinant) * input.normal - tilt);
}
