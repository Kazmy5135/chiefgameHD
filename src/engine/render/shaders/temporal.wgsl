// 时域抗锯齿。输出比输入大时，每帧错开的采样落在不同的输出像素上，几帧就攒出细节。
// ACCUMULATE 时场景静止，改为对全部帧求平均（截图用）。
// check: ACCUMULATE=true
// check: ACCUMULATE=false
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/color.wgsl"
#include "engine/shaders/sampling.wgsl"
#include "engine/shaders/finite.wgsl"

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
  let uv = (vec2f(pixel) + 0.5) / vec2f(textureDimensions(output));
  let sample = sampleCurrent(pixel, uv);
  let color = sample.color;
  if (params.currentWeight >= 1.0) {
    textureStore(output, pixel, vec4f(color, 1.0));
    return;
  }
#if ACCUMULATE
  let average = textureLoad(history, pixel, 0).rgb;
  textureStore(output, pixel, vec4f(mix(average, color, params.currentWeight), 1.0));
#else
  let previousUv = uv - motionOfNearest(sample.nearest);
  if (any(previousUv < vec2f(0.0)) || any(previousUv > vec2f(1.0))) {
    textureStore(output, pixel, vec4f(color, 1.0));
    return;
  }
  let sharp = sampleCatmullRom(history, linearClamp, previousUv, vec2f(textureDimensions(history))).rgb
    * frame.exposureChange;
  // 历史里进了坏值就重新来，不然会一帧传一帧
  if (!isFiniteColor(sharp)) {
    textureStore(output, pixel, vec4f(color, 1.0));
    return;
  }
  let previous = clipToNeighborhood(compress(max(sharp, vec3f(0.0))), sample.nearest);
  let blended = mix(previous, compress(color), params.currentWeight * sample.confidence);
  textureStore(output, pixel, vec4f(expand(blended), 1.0));
#endif
}

struct CurrentSample {
  color: vec3f,
  // 离这个输出像素最近的输入像素
  nearest: vec2i,
  // 那个输入像素的采样点离得多近：1 正好落在上面
  confidence: f32,
}

// 一样大时直接取；输入小时按采样点到输出像素的距离加权，采样点每帧随抖动挪动
fn sampleCurrent(pixel: vec2u, uv: vec2f) -> CurrentSample {
  let size = vec2f(textureDimensions(current));
  let outputSize = vec2f(textureDimensions(output));
  if (all(size == outputSize)) {
    return CurrentSample(textureLoad(current, pixel, 0).rgb, vec2i(pixel), 1.0);
  }
  let position = uv * size + frame.jitter;
  let nearest = vec2i(floor(position));
  var sum = vec3f(0.0);
  var total = 0.0;
  var closest = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let neighbor = nearest + vec2i(x, y);
      let offset = (vec2f(neighbor) + 0.5 - position) * outputSize / size;
      let weight = exp(-2.29 * dot(offset, offset));
      let inside = clamp(neighbor, vec2i(0), vec2i(size) - 1);
      sum += compress(textureLoad(current, inside, 0).rgb) * weight;
      total += weight;
      closest = max(closest, weight);
    }
  }
  return CurrentSample(expand(sum / total), clamp(nearest, vec2i(0), vec2i(size) - 1), closest);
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
