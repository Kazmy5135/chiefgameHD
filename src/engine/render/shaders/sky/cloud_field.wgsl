// 云层的形状：某一点有多浓。水平方向无限铺开，按风整体移动，云缝留在原地。
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/math.wgsl"

struct CloudLayer {
  // 从场地看云缝的方向，和它的半径（米）。云缝顺着这个方向斜着穿过云层，低头抬头都看得透
  gapDirection: vec3f,
  gapRadius: f32,
  // 0 合上，1 完全裂开
  gap: f32,
  // 云已经飘了多远，米
  drift: vec2f,
  // 云底、云层厚度、一团云有多大，米
  base: f32,
  thickness: f32,
  puffSize: f32,
  // 0 晴，1 盖满
  cover: f32,
  // 最浓处的消光系数，1/米
  extinction: f32,
  // 云团自己翻滚了多远，米
  churn: f32,
  // 云层上方的天光、云缝里的强光、地平线的雾、地面反上来的光，尼特
  skylight: vec3f,
  gapLight: vec3f,
  haze: vec3f,
  bounce: vec3f,
}

@group(1) @binding(0) var<uniform> layer: CloudLayer;
@group(1) @binding(1) var cloudNoise: texture_3d<f32>;

// 一张噪声贴图铺多少个云团
const PUFFS_PER_TILE = 4.0;

// 细絮平均咬掉多少；不必看清细节的地方直接减它
const MEAN_EROSION = 0.24;

// 更大的一层起伏：让有的地方厚有的地方薄，也打破平铺的重复
fn broadSwell(position: vec3f) -> f32 {
  let uvw = withCloud(position) / tileSize();
  return textureSampleLevel(cloudNoise, linearRepeat, uvw.xzy * vec3f(0.23, 0.23, 0.0) + 0.37, 0.0).r;
}

// 每米消光多少
fn cloudExtinction(position: vec3f, broad: f32) -> f32 {
  let body = cloudBody(position, broad);
  if (body <= 0.0) {
    return 0.0;
  }
  // 细絮从边上往里咬，往上翻得比整体快
  let wisp = (withCloud(position) + vec3f(layer.churn * 0.4, -layer.churn, layer.churn * 0.2)) / tileSize();
  let coarse = textureSampleLevel(cloudNoise, linearRepeat, wisp * 3.3, 0.0).g;
  let fine = textureSampleLevel(cloudNoise, linearRepeat, wisp * 9.7, 0.0).b;
  return extinctionOf(body - (1.0 - coarse) * 0.34 - (1.0 - fine) * 0.16, position, broad);
}

// 省掉细絮的版本，算光被挡多少时用
fn smoothExtinction(position: vec3f, broad: f32) -> f32 {
  return extinctionOf(cloudBody(position, broad) - MEAN_EROSION, position, broad);
}

fn extinctionOf(density: f32, position: vec3f, broad: f32) -> f32 {
  // 云缝里不是空的，还飘着透光的薄云
  return saturate(density * 2.0) * layer.extinction * (1.0 - gapOpening(position, broad) * 0.85);
}

// 云团的大形，不大于 0 就是没有云
fn cloudBody(position: vec3f, broad: f32) -> f32 {
  let height = (position.y - layer.base) / layer.thickness;
  if (height <= 0.0 || height >= 1.0) {
    return 0.0;
  }
  let uvw = withCloud(position) / tileSize();
  let shape = textureSampleLevel(cloudNoise, linearRepeat, uvw * vec3f(1.0, 1.4, 1.0), 0.0).r;
  // 底下鼓、上面散：云底一团团垂下来
  let profile = smoothstep(0.0, 0.55, height) * smoothstep(1.0, 0.45, height);
  let cover = layer.cover + (broad - 0.5) * 1.3;
  return shape * 0.9 + cover - 0.75 - (1.0 - profile) * 0.6;
}

// 跟着云一起飘的坐标
fn withCloud(position: vec3f) -> vec3f {
  return position - vec3f(layer.drift.x, 0.0, layer.drift.y);
}

fn tileSize() -> f32 {
  return layer.puffSize * PUFFS_PER_TILE;
}

// 云缝的边不是圆的：跟着云的大起伏歪扭
fn gapOpening(position: vec3f, broad: f32) -> f32 {
  return layer.gap * (1.0 - smoothstep(0.0, 1.4, distanceToGap(position) + (broad - 0.5) * 0.8));
}

// 离云缝中轴多远，以云缝的半径为 1
fn distanceToGap(position: vec3f) -> f32 {
  return length(cross(position, layer.gapDirection)) / layer.gapRadius;
}

// 云缝穿出某个高度的地方
fn gapAt(height: f32) -> vec3f {
  return layer.gapDirection * (height / layer.gapDirection.y);
}
