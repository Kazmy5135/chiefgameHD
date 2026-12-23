// 每个视角一份的公共参数（组 0），和坐标变换。所有 pass 都能用。
struct Frame {
  // 带 TAA 抖动，光栅化用它
  viewProjection: mat4x4f,
  inverseViewProjection: mat4x4f,
  // 不带抖动，算运动矢量用
  stableViewProjection: mat4x4f,
  previousViewProjection: mat4x4f,
  view: mat4x4f,
  cameraPosition: vec3f,
  near: f32,
  resolution: vec2f,
  inverseResolution: vec2f,
  time: f32,
  deltaTime: f32,
  frameIndex: u32,
  // 亮度乘它得到写进 HDR 的数值
  exposure: f32,
  // 从场景指向主光
  sunDirection: vec3f,
  rain: f32,
  // 主光照度，勒克斯
  sunIlluminance: vec3f,
  wetness: f32,
  steam: f32,
  fogDensity: f32,
  fogColor: vec3f,
  fogHeight: f32,
  wind: vec3f,
  // 水面现在的高度，米，算上了暴雨涨的。没有水的场景里低到什么都碰不到
  waterLevel: f32,
  // 最低的地面多低，米
  lowestGround: f32,
  // 这一帧画面整体挪了多少，像素，向右向下为正
  jitter: vec2f,
  // 这一帧的曝光是上一帧的几倍；上一帧存下的、乘过曝光的颜色要先乘它。刚切过镜头时是 1
  exposureChange: f32,
  // 镜头跟着的人：在哪、看得见他要多粗的一条道，米。w 是 0 就是没跟着谁
  focus: vec4f,
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var linearClamp: sampler;
@group(0) @binding(2) var linearRepeat: sampler;
@group(0) @binding(3) var pointClamp: sampler;
@group(0) @binding(4) var anisotropicRepeat: sampler;
// 反向深度：参考值大于等于贴图里的值算亮
@group(0) @binding(5) var shadowSampler: sampler_comparison;

fn clipFromUv(uv: vec2f) -> vec2f {
  return vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
}

fn uvFromClip(clip: vec2f) -> vec2f {
  return vec2f(clip.x * 0.5 + 0.5, 0.5 - clip.y * 0.5);
}

// 沿相机朝向的距离，米。深度 0（天空）得到极大值。
fn viewDepthFromDepth(depth: f32) -> f32 {
  return frame.near / max(depth, 1e-7);
}

fn worldFromDepth(uv: vec2f, depth: f32) -> vec3f {
  let position = frame.inverseViewProjection * vec4f(clipFromUv(uv), depth, 1.0);
  return position.xyz / position.w;
}

// 从相机穿过这个像素的方向
fn cameraRay(uv: vec2f) -> vec3f {
  return normalize(worldFromDepth(uv, 1.0) - frame.cameraPosition);
}
