// check: SHADOW_SAMPLES=1u
// 体素雾第一步：每个体素里有多少水汽、朝相机散射多少光。
#include "engine/shaders/indirect.wgsl"
#include "engine/shaders/noise.wgsl"
#include "engine/shaders/fog.wgsl"
#include "engine/shaders/gbuffer.wgsl"
#include "plugins/vfx/shaders/fog/medium.wgsl"
#include "engine/shaders/incident_light.wgsl"
#include "plugins/vfx/shaders/lib/scattering.wgsl"

struct Reprojection {
  // 上一帧占多少；0 表示没有可用的上一帧
  historyWeight: f32,
}

@group(1) @binding(0) var<uniform> reprojection: Reprojection;
@group(1) @binding(1) var previousMedium: texture_3d<f32>;
// rgb 是每米散射进来的光，已预曝光；a 是消光系数
@group(1) @binding(2) var output: texture_storage_3d<rgba16float, write>;

@compute @workgroup_size(8, 8, 4)
fn injectFog(@builtin(global_invocation_id) voxel: vec3u) {
  let size = vec3f(textureDimensions(output));
  // 每帧在体素里换一个位置取样，靠上一帧抹平
  let random = vec3f(hash3u(vec3u(voxel.xy, voxel.z + frame.frameIndex * 131u))) * (1.0 / 4294967295.0);
  let center = worldAt((vec3f(voxel) + 0.5) / size);
  let uvw = keepInFront((vec3f(voxel) + random) / size, size.z);
  let position = worldAt(uvw);
  let viewDepth = depthFromFogSlice(uvw.z);

  let medium = mediumAt(position);
  let voxelSize = depthFromFogSlice(uvw.z + 1.0 / size.z) - viewDepth;
  let direct = directLight(position, uvw.xy, viewDepth, voxelSize, random);
  let light = medium.scattering * direct + medium.ambientScattering * ambientLight(position);
  let fresh = vec4f(light, medium.extinction);
  textureStore(output, voxel, blendHistory(fresh, center));
}

// 跨着墙的体素有一半在墙那边；取样点落过去的话，外面的光会从墙上透出来。
// 拉回到这个像素看得见的最远处，墙后面本来也看不见
fn keepInFront(uvw: vec3f, sliceCount: f32) -> vec3f {
  let depth = textureLoad(gDepth, vec2u(uvw.xy * frame.resolution), 0);
  let surface = fogSliceFromDepth(viewDepthFromDepth(depth) * 0.98);
  return vec3f(uvw.xy, clamp(uvw.z, 0.0, max(surface, 0.5 / sliceCount)));
}

fn worldAt(uvw: vec3f) -> vec3f {
  let viewDepth = depthFromFogSlice(uvw.z);
  return worldFromDepth(uvw.xy, frame.near / viewDepth);
}

// 上下两个朝向取平均，正好剩下四面八方的平均亮度
fn ambientLight(position: vec3f) -> vec3f {
  let up = vec3f(0.0, 1.0, 0.0);
  return 0.5 * (sampleIrradiance(position, up) + sampleIrradiance(position, -up)) * atmosphere.skyScattering;
}

// 查太阳影子的位置在垂直于光的方向上散开，几帧平均下来光柱的边就化开了
fn softShaftPoint(position: vec3f, random: vec3f) -> vec3f {
  let axis = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(frame.sunDirection.x) > 0.7);
  let right = normalize(cross(axis, frame.sunDirection));
  let up = cross(frame.sunDirection, right);
  let angle = random.y * 2.0 * PI;
  let away = sqrt(random.z) * atmosphere.shaftBlur;
  return position + (right * cos(angle) + up * sin(angle)) * away;
}

// 主光和灯。各向同性的散射把光均匀分到整个球面，所以除以 4π
fn directLight(position: vec3f, uv: vec2f, viewDepth: f32, voxelSize: f32, random: vec3f) -> vec3f {
  let toCamera = normalize(frame.cameraPosition - position);

  let sun = shadowedSun(softShaftPoint(position, random), random.x);
  let sunShade = steamOpticalDepth(position, sun.direction, 0.0);
  let sunScatter = multipleScattering(sunShade, dot(-sun.direction, toCamera), atmosphere.anisotropy);
  var light = sun.irradiance * sunScatter * atmosphere.sunScattering * frame.exposure / (4.0 * PI);

  var cursor = beginLights(clusterIndex(uv, viewDepth));
  while (nextLight(&cursor)) {
    let lamp = shadowedLight(lights[cursor.light], position, voxelSize, random.x);
    let scatter = multipleScattering(0.0, dot(-lamp.direction, toCamera), atmosphere.anisotropy);
    light += lamp.irradiance * scatter * atmosphere.lampScattering * frame.exposure / (4.0 * PI);
  }
  return light;
}

// 和上一帧同一个位置的结果混合；转镜头露出来的地方没有上一帧，直接用新的
fn blendHistory(fresh: vec4f, position: vec3f) -> vec4f {
  let clip = frame.previousViewProjection * vec4f(position, 1.0);
  let uvw = vec3f(uvFromClip(clip.xy / max(clip.w, 1e-3)), fogSliceFromDepth(clip.w));
  if (clip.w <= 0.0 || any(uvw < vec3f(0.0)) || any(uvw > vec3f(1.0))) {
    return fresh;
  }
  let history = textureSampleLevel(previousMedium, linearClamp, uvw, 0.0);
  return mix(fresh, history, reprojection.historyWeight);
}
