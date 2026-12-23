// 面片粒子的朝向。受光和绘制两处要用同一套轴，六个方向的光才对得上贴图。
#include "engine/shaders/frame.wgsl"

struct SpriteBasis {
  right: vec3f,
  up: vec3f,
  // 指向相机
  front: vec3f,
}

// 正对相机的位置而不是画面平面，画面边上的汽团才不会被拉斜
fn cameraFacingBasis(position: vec3f, rotation: f32, isMirrored: bool) -> SpriteBasis {
  let front = normalize(frame.cameraPosition - position);
  let cameraUp = vec3f(frame.view[0].y, frame.view[1].y, frame.view[2].y);
  let right = normalize(cross(cameraUp, front));
  let up = cross(front, right);
  let c = cos(rotation);
  let s = sin(rotation);
  let turnedRight = right * c + up * s;
  return SpriteBasis(select(turnedRight, -turnedRight, isMirrored), up * c - right * s, front);
}
