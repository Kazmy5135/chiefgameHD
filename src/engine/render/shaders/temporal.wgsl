// 时域抗锯齿。ACCUMULATE 时场景静止，改为对全部帧求平均（截图用）。
// check: ACCUMULATE=true
// check: ACCUMULATE=false
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/color.wgsl"

struct Params {
  // 当前帧占多少；历史无效时为 1
  currentWeight: f32,
}

@group(1) @binding(0) var<uniform> params: Params;
@group(1) @binding(1) var current: texture_2d<f32>;
@group(1) @binding(2) var history: texture_2d<f32>;
@group(1) @binding(3) var output: texture_storage_2d<rgba16float, write>;
@group(1) @binding(4) var gMotion: texture_2d<f32>;
@group(1) @binding(5) var gDepth: texture_depth_2d;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let pixel = id.xy;
  let color = textureLoad(current, pixel, 0).rgb;
  if (params.currentWeight >= 1.0) {
    textureStore(output, pixel, vec4f(color, 1.0));
    return;
  }
#if ACCUMULATE
  let average = textureLoad(history, pixel, 0).rgb;
  textureStore(output, pixel, vec4f(mix(average, color, params.currentWeight), 1.0));
#else
  let uv = (vec2f(pixel) + 0.5) * frame.inverseResolution;
  let previousUv = uv - motionOfNearest(vec2i(pixel));
  if (any(previousUv < vec2f(0.0)) || any(previousUv > vec2f(1.0))) {
    textureStore(output, pixel, vec4f(color, 1.0));
    return;
  }
  let previous = clipToNeighborhood(compress(sampleHistory(previousUv)), vec2i(pixel));
  let blended = mix(previous, compress(color), params.currentWeight);
  textureStore(output, pixel, vec4f(expand(blended), 1.0));
#endif
}

// 按亮度压缩后再混合，亮点不会闪
fn compress(color: vec3f) -> vec3f {
  return yCoCgFromRgb(color / (1.0 + luminance(color)));
}

fn expand(encoded: vec3f) -> vec3f {
  let color = rgbFromYCoCg(encoded);
  return max(color, vec3f(0.0)) / max(1.0 - luminance(color), 1e-3);
}

// 取 3×3 里离相机最近的像素的运动，物体边缘才跟得住。天空没写运动，用相机转动推出来
fn motionOfNearest(pixel: vec2i) -> vec2f {
  let limit = vec2i(textureDimensions(gDepth)) - 1;
  var nearestDepth = 0.0;
  var nearestPixel = pixel;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let neighbor = clamp(pixel + vec2i(x, y), vec2i(0), limit);
      let depth = textureLoad(gDepth, neighbor, 0);
      if (depth > nearestDepth) {
        nearestDepth = depth;
        nearestPixel = neighbor;
      }
    }
  }
  if (nearestDepth > 0.0) {
    return textureLoad(gMotion, nearestPixel, 0).xy;
  }
  let uv = (vec2f(pixel) + 0.5) * frame.inverseResolution;
  let far = frame.cameraPosition + cameraRay(uv) * 1e5;
  let previous = frame.previousViewProjection * vec4f(far, 1.0);
  let stable = frame.stableViewProjection * vec4f(far, 1.0);
  return uvFromClip(stable.xy / stable.w) - uvFromClip(previous.xy / previous.w);
}

// 把历史拉回当前邻域的颜色范围，去掉拖影
fn clipToNeighborhood(previous: vec3f, pixel: vec2i) -> vec3f {
  let limit = vec2i(textureDimensions(current)) - 1;
  var sum = vec3f(0.0);
  var squares = vec3f(0.0);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let color = compress(textureLoad(current, clamp(pixel + vec2i(x, y), vec2i(0), limit), 0).rgb);
      sum += color;
      squares += color * color;
    }
  }
  let mean = sum / 9.0;
  let deviation = sqrt(max(squares / 9.0 - mean * mean, vec3f(0.0))) * 1.25;
  let offset = previous - mean;
  let excess = abs(offset) / max(deviation, vec3f(1e-5));
  return mean + offset / max(1.0, max(excess.x, max(excess.y, excess.z)));
}

// Catmull-Rom 重采样，5 次双线性读取；比双线性清晰
fn sampleHistory(uv: vec2f) -> vec3f {
  let position = uv * frame.resolution;
  let center = floor(position - 0.5) + 0.5;
  let f = position - center;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  let w3 = f * f * (-0.5 + 0.5 * f);
  let w12 = w1 + w2;
  let uv0 = (center - 1.0) * frame.inverseResolution;
  let uv12 = (center + w2 / w12) * frame.inverseResolution;
  let uv3 = (center + 2.0) * frame.inverseResolution;
  let color =
    historyAt(vec2f(uv12.x, uv0.y)) * w12.x * w0.y +
    historyAt(vec2f(uv0.x, uv12.y)) * w0.x * w12.y +
    historyAt(uv12) * w12.x * w12.y +
    historyAt(vec2f(uv3.x, uv12.y)) * w3.x * w12.y +
    historyAt(vec2f(uv12.x, uv3.y)) * w12.x * w3.y;
  let weight = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return max(color / weight, vec3f(0.0));
}

fn historyAt(uv: vec2f) -> vec3f {
  return textureSampleLevel(history, linearClamp, uv, 0.0).rgb;
}
