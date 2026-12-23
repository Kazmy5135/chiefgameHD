// 局部灯的数据格式、分簇尺寸和衰减。不占绑定。
const CLUSTER_COUNT_X = 16;
const CLUSTER_COUNT_Y = 9;
const CLUSTER_COUNT_Z = 24;
const CLUSTER_NEAR = 0.5;
const CLUSTER_FAR = 160.0;

const LIGHT_POINT = 0u;
const LIGHT_SPOT = 1u;
const LIGHT_RECT = 2u;

struct Light {
  position: vec3f,
  range: f32,
  // 坎德拉
  intensity: vec3f,
  kind: u32,
  // 光照出去的方向
  direction: vec3f,
  // 发光体半径，米；决定高光大小
  radius: f32,
  // 面光的宽度方向
  right: vec3f,
  halfWidth: f32,
  halfHeight: f32,
  // 聚光边缘：saturate(cos * spotScale + spotOffset)²
  spotScale: f32,
  spotOffset: f32,
  // 第一层阴影的下标，-1 没有阴影
  shadowLayer: i32,
  // 高光留几成
  specular: f32,
}

// 平方反比，到 range 处平滑归零
fn distanceFalloff(distanceSquared: f32, range: f32) -> f32 {
  let ratio = distanceSquared / (range * range);
  let window = saturate(1.0 - ratio * ratio);
  return window * window / max(distanceSquared, 1e-4);
}

fn spotFalloff(light: Light, toLight: vec3f) -> f32 {
  if (light.kind != LIGHT_SPOT) {
    return 1.0;
  }
  let edge = saturate(dot(-toLight, light.direction) * light.spotScale + light.spotOffset);
  return edge * edge;
}
