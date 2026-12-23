// 面向相机的小方片。
#include "engine/shaders/frame.wgsl"

/** 三角带的四个角，-1 到 1。 */
fn quadCorner(vertex: u32) -> vec2f {
  return vec2f(f32(vertex & 1u), f32(vertex >> 1u)) * 2.0 - 1.0;
}

/** 相机右方和上方的世界方向。 */
fn cameraRight() -> vec3f {
  return vec3f(frame.view[0].x, frame.view[1].x, frame.view[2].x);
}

fn cameraUp() -> vec3f {
  return vec3f(frame.view[0].y, frame.view[1].y, frame.view[2].y);
}

/** 相机朝向。 */
fn cameraForward() -> vec3f {
  return -vec3f(frame.view[0].z, frame.view[1].z, frame.view[2].z);
}

/** 沿 axis 拉长、绕着它转向相机的方片。 */
fn axialBillboard(center: vec3f, axis: vec3f, halfWidth: f32, halfLength: f32, corner: vec2f) -> vec3f {
  let side = normalize(cross(axis, frame.cameraPosition - center) + vec3f(1e-6, 0.0, 0.0));
  return center + side * (corner.x * halfWidth) + axis * (corner.y * halfLength);
}

/** 一个像素在这个距离上有多宽，米。比它细的东西要画成一个像素宽，再按比例变淡。 */
fn pixelWidth(position: vec3f) -> f32 {
  // 投影矩阵的 [1][1] 等于视图投影第二行去掉平移后的长度。
  let row = vec3f(frame.stableViewProjection[0].y, frame.stableViewProjection[1].y, frame.stableViewProjection[2].y);
  return 2.0 * distance(position, frame.cameraPosition) / (length(row) * frame.resolution.y);
}

/**
 * 比一个像素细的水丝画成 drawn 宽以后该淡到几成。照实按宽窄比算，十几米外一缕缕的水就全没了；
 * 真的水旁边还裹着碎沫和更细的丝，所以淡得慢一些。
 */
fn threadFade(width: f32, drawn: f32) -> f32 {
  return sqrt(saturate(width / drawn));
}

/** 以 center 为心、半径 reach 米的东西整个在画面外。看不见的方片先剔掉，不去算光。 */
fn isOffscreen(center: vec3f, reach: f32) -> bool {
  let clip = frame.viewProjection * vec4f(center, 1.0);
  let rows = transpose(frame.viewProjection);
  let depth = length(rows[3].xyz);
  let margin = (vec2f(length(rows[0].xyz), length(rows[1].xyz)) + depth) * reach;
  return clip.w < -depth * reach || any(abs(clip.xy) > clip.w + margin);
}
