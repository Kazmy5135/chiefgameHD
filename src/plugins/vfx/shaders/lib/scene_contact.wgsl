// 粒子和画面里的表面、水面的接触。只认得相机看得见的表面，看不见的地方当作空的。
#include "engine/shaders/gbuffer.wgsl"

// 深度图没有厚度：钻到表面后面超过这个距离，就当它本来就在后面
const SURFACE_THICKNESS = 0.4;

struct Contact {
  isTouching: bool,
  // 沿法线推出去多远就不再相碰，米
  penetration: f32,
  normal: vec3f,
  isWater: bool,
}

fn findContact(position: vec3f, radius: f32) -> Contact {
  let sunk = radius + frame.waterLevel - position.y;
  let water = Contact(sunk > 0.0, sunk, vec3f(0.0, 1.0, 0.0), true);
  let clip = frame.viewProjection * vec4f(position, 1.0);
  if (clip.w <= frame.near) {
    return water;
  }
  let uv = uvFromClip(clip.xy / clip.w);
  if (any(uv < vec2f(0.0)) || any(uv >= vec2f(1.0))) {
    return water;
  }
  let pixel = vec2u(uv * frame.resolution);
  let depth = textureLoad(gDepth, pixel, 0);
  let behind = clip.w - viewDepthFromDepth(depth);
  if (depth <= 0.0 || behind < -radius * 2.0 || behind > SURFACE_THICKNESS) {
    return water;
  }
  // 用表面点的切平面量距离，斜着擦过去也准
  let normal = octahedralDecode(textureLoad(gNormal, pixel, 0).xy);
  let surface = worldFromDepth(uv, depth);
  let penetration = radius - dot(position - surface, normal);
  if (penetration <= 0.0 || penetration > SURFACE_THICKNESS + radius) {
    return water;
  }
  return Contact(true, penetration, normal, false);
}
