// 近处的雨，一根一根画。雨滴住在跟着相机走的盒子里，出了一边从另一边进来，但位置固定在世界上。
// check: SHADOW_SAMPLES=1
#include "plugins/water-rain/shaders/rain/rain_look.wgsl"

struct Streak {
  @builtin(position) position: vec4f,
  @location(0) corner: vec2f,
  @location(1) @interpolate(flat) color: vec4f,
}

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Streak {
  let hidden = Streak(vec4f(0.0, 0.0, -1.0, 1.0), vec2f(0.0), vec4f(0.0));
  let chance = random4(instance, 71u);
  let side = 2.0 * rainLook.radius;
  let eye = frame.cameraPosition;
  let speed = rainLook.fallSpeed * (0.85 + 0.3 * random2(instance, 72u).x);
  let height = (fract(chance.y - frame.time * speed / side - eye.y / side) - 0.5) * side;
  // 横向偏移由高度算出，不用「风速 × 时间」，风变了雨丝也不会整片跳走。
  let slant = rainSlant();
  let ground = fract(chance.xz - (eye.xz + slant * height) / side) - 0.5;
  let center = eye + vec3f(ground.x * side, height, ground.y * side);
  if (chance.w >= localRain(center)) {
    return hidden;
  }
  let toCamera = distance(center, eye);
  let fade = smoothstep(0.35, 1.0, toCamera) * (1.0 - smoothstep(0.8, 1.0, toCamera / rainLook.radius));
  let exposure = rainExposure(center);
  if (fade * exposure < 0.01) {
    return hidden;
  }
  let axis = normalize(vec3f(slant.x, -1.0, slant.y));
  let halfLength = speed * rainLook.shutter * 0.5;
  let halfWidth = rainLook.width * (0.35 + 0.3 * chance.w);
  let drawn = max(halfWidth, pixelWidth(center) * 0.55);
  if (isOffscreen(center, halfLength + drawn)) {
    return hidden;
  }
  let corner = quadCorner(vertex);
  let position = axialBillboard(center, axis, drawn, halfLength, corner);
  let opacity = rainLook.opacity * fade * exposure * halfWidth / drawn;
  let light = spriteLight(vertex, center, normalize(center - eye), 1.0) * rainLook.color;
  return Streak(frame.viewProjection * vec4f(position, 1.0), corner, vec4f(light * opacity * rainLook.brightness, opacity * 0.5));
}

@fragment
fn fragmentMain(streak: Streak) -> @location(0) vec4f {
  let across = 1.0 - streak.corner.x * streak.corner.x;
  let along = 1.0 - smoothstep(0.55, 1.0, abs(streak.corner.y));
  return streak.color * across * along;
}
