// check: DIVISOR=2 SLICES=2 STEPS=4
// 地平线环境遮蔽（GTAO）：沿几条屏幕方向找两侧最高的遮挡，对余弦加权的可见度解析积分。
// 需要 define SLICES、STEPS、DIVISOR。
#include "engine/shaders/gbuffer.wgsl"
#include "engine/shaders/sampling.wgsl"

struct Params {
  // 遮挡最远算到多少米
  radius: f32,
}

@group(1) @binding(0) var<uniform> params: Params;
@group(1) @binding(1) var hzb: texture_2d<f32>;
@group(1) @binding(2) var output: texture_storage_2d<r8unorm, write>;

// 半径最外面这一段逐渐不算，遮挡边界才没有硬圈
const FALLOFF_RANGE = 0.6;
// 再近的东西也不让采样半径超过这么多像素，缓存和噪点都受不了
const WIDEST_RADIUS = 96.0;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let pixel = min(id.xy * u32(DIVISOR), vec2u(frame.resolution) - 1u);
  let depth = textureLoad(gDepth, pixel, 0);
  if (depth == 0.0) {
    textureStore(output, id.xy, vec4f(1.0));
    return;
  }
  let uv = pixelUv(pixel);
  let center = viewPosition(uv, depth);
  let toViewer = normalize(-center);
  let world = octahedralDecode(textureLoad(gNormal, pixel, 0).xy);
  let normal = normalize((frame.view * vec4f(world, 0.0)).xyz);

  let pixelsPerMeter = frame.resolution.y * 0.5 * projectionScale().y / -center.z;
  let radius = min(params.radius * pixelsPerMeter, WIDEST_RADIUS);
  if (radius < 1.0) {
    textureStore(output, id.xy, vec4f(1.0));
    return;
  }
  let sliceNoise = interleavedGradientNoise(vec2f(id.xy), frame.frameIndex);
  let stepNoise = fract(sliceNoise * 7.0 + f32(id.x + 2u * id.y) * 0.618034);
  var visibility = 0.0;
  for (var slice = 0; slice < SLICES; slice++) {
    let angle = (f32(slice) + sliceNoise) * PI / f32(SLICES);
    visibility += sliceVisibility(uv, center, toViewer, normal, vec2f(cos(angle), sin(angle)), radius, stepNoise);
  }
  textureStore(output, id.xy, vec4f(saturate(visibility / f32(SLICES))));
}

fn sliceVisibility(uv: vec2f, center: vec3f, toViewer: vec3f, normal: vec3f, direction: vec2f, radius: f32, noise: f32) -> f32 {
  // 屏幕 y 朝下，观察空间 y 朝上
  let along = vec3f(direction.x, -direction.y, 0.0);
  let tangent = normalize(along - toViewer * dot(along, toViewer));
  let axis = cross(tangent, toViewer);
  let projected = normal - axis * dot(normal, axis);
  let projectedLength = max(length(projected), 1e-4);
  let side = sign(dot(tangent, projected));
  let tilt = side * acos(clamp(dot(projected, toViewer) / projectedLength, -1.0, 1.0));

  // 没有遮挡时地平线就是表面自己的切平面
  let forwardLimit = cos(tilt + PI * 0.5);
  let backwardLimit = cos(tilt - PI * 0.5);
  var forward = forwardLimit;
  var backward = backwardLimit;
  for (var step = 0; step < STEPS; step++) {
    let fraction = (f32(step) + noise) / f32(STEPS);
    // 越近采得越密
    let offset = direction * max(fraction * fraction * radius, 1.0 + f32(step));
    forward = raiseHorizon(forward, forwardLimit, uv, offset, center, toViewer);
    backward = raiseHorizon(backward, backwardLimit, uv, -offset, center, toViewer);
  }
  let high = tilt + clamp(acos(clamp(forward, -1.0, 1.0)) - tilt, -PI * 0.5, PI * 0.5);
  let low = tilt + clamp(-acos(clamp(backward, -1.0, 1.0)) - tilt, -PI * 0.5, PI * 0.5);
  return projectedLength * (arc(high, tilt) + arc(low, tilt));
}

fn arc(horizon: f32, tilt: f32) -> f32 {
  return 0.25 * (-cos(2.0 * horizon - tilt) + cos(tilt) + 2.0 * horizon * sin(tilt));
}

fn raiseHorizon(horizon: f32, limit: f32, uv: vec2f, offset: vec2f, center: vec3f, toViewer: vec3f) -> f32 {
  let sampleUv = uv + offset * frame.inverseResolution;
  if (any(sampleUv < vec2f(0.0)) || any(sampleUv > vec2f(1.0))) {
    return horizon;
  }
  // 走得远就读粗一级的深度
  let mip = u32(clamp(log2(length(offset)) - 3.0, 0.0, 4.0));
  let size = vec2f(textureDimensions(hzb, mip));
  let depth = textureLoad(hzb, vec2u(min(sampleUv * size, size - 1.0)), mip).r;
  if (depth <= 0.0) {
    return horizon;
  }
  let delta = viewPosition(sampleUv, depth) - center;
  let distance = length(delta);
  let falloff = saturate((params.radius - distance) / (params.radius * FALLOFF_RANGE));
  return max(horizon, mix(limit, dot(delta, toViewer) / max(distance, 1e-5), falloff));
}

fn viewPosition(uv: vec2f, depth: f32) -> vec3f {
  let distance = viewDepthFromDepth(depth);
  return vec3f(clipFromUv(uv) / projectionScale() * distance, -distance);
}

// 投影矩阵对角线上的两项。视图旋转不改变行向量的长度，所以能从 viewProjection 里取回来
fn projectionScale() -> vec2f {
  let m = frame.viewProjection;
  return vec2f(length(vec3f(m[0].x, m[1].x, m[2].x)), length(vec3f(m[0].y, m[1].y, m[2].y)));
}
