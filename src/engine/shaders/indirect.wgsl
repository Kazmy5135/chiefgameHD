// 全场辐照度体。占用组 1 的 120–123 号绑定。
// 每张 3D 纹理管一种颜色：rgb 是方向系数 b，a 是平均值，单位尼特；
// 朝向 n 的白色漫反射表面反射出 max(0, a + dot(b, n))。
#include "engine/shaders/frame.wgsl"

struct IrradianceVolume {
  origin: vec3f,
  size: vec3f,
}

@group(1) @binding(120) var irradianceR: texture_3d<f32>;
@group(1) @binding(121) var irradianceG: texture_3d<f32>;
@group(1) @binding(122) var irradianceB: texture_3d<f32>;
@group(1) @binding(123) var<uniform> irradianceVolume: IrradianceVolume;

// 已预曝光
fn sampleIrradiance(position: vec3f, normal: vec3f) -> vec3f {
  let uvw = (position - irradianceVolume.origin) / irradianceVolume.size;
  let direction = vec4f(normal, 1.0);
  let color = vec3f(
    dot(textureSampleLevel(irradianceR, linearClamp, uvw, 0.0), direction),
    dot(textureSampleLevel(irradianceG, linearClamp, uvw, 0.0), direction),
    dot(textureSampleLevel(irradianceB, linearClamp, uvw, 0.0), direction),
  );
  return max(color, vec3f(0.0)) * frame.exposure;
}

// 贴在表面上的一点从 direction 那边收到多少光，已预曝光。体素比墙厚得多，沿法线推开一格再取，
// 免得插值混进墙另一侧的光
fn sampleSurfaceIrradiance(position: vec3f, normal: vec3f, direction: vec3f) -> vec3f {
  let voxelSize = irradianceVolume.size.x / f32(textureDimensions(irradianceR).x);
  return sampleIrradiance(position + normal * voxelSize, direction);
}
