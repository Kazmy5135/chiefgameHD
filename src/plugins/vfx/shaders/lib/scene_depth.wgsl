// 半透明的东西和不透明表面相交时怎么过渡。
#include "engine/shaders/gbuffer.wgsl"

fn viewDepthOf(position: vec3f) -> f32 {
  return dot(vec4f(position, 1.0), vec4f(frame.viewProjection[0].w, frame.viewProjection[1].w,
    frame.viewProjection[2].w, frame.viewProjection[3].w));
}

fn sceneDepthAt(pixel: vec2f) -> f32 {
  return viewDepthFromDepth(textureLoad(gDepth, vec2u(pixel), 0));
}

// 前后各厚 halfThickness 的一团，有多大比例既在相机前面、又没被表面挡住
fn exposedFraction(sceneDepth: f32, viewDepth: f32, halfThickness: f32) -> f32 {
  let nearest = max(viewDepth - halfThickness, frame.near);
  let farthest = min(viewDepth + halfThickness, sceneDepth);
  return saturate((farthest - nearest) / (2.0 * halfThickness));
}

// 贴着镜头的水滴、碎屑会变成糊满画面的一大块，近到两米就开始淡掉
fn clearOfLens(viewDepth: f32) -> f32 {
  return smoothstep(0.7, 2.2, viewDepth);
}

// 镜头钻进一团汽里，整屏就只剩它的颜色：汽团越大，离得越远就要开始让开
fn clearOfPuff(viewDepth: f32, radius: f32) -> f32 {
  return smoothstep(0.7, 1.9, viewDepth / max(radius, 0.8));
}

// 没有厚度的东西：在表面后面就看不见，留一点过渡免得锯齿
fn exposedThin(pixel: vec2f, viewDepth: f32) -> f32 {
  return saturate((sceneDepthAt(pixel) - viewDepth) * 40.0 + 1.0);
}
