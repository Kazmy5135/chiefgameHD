// 糊在镜头上的墨，和被烫时四周发红变糊。
#include "engine/shaders/fullscreen.wgsl"
#include "engine/shaders/indirect.wgsl"
#include "engine/shaders/sampling.wgsl"
#include "plugins/vfx/shaders/lib/noise_volume.wgsl"

const INK_ABSORPTION = vec3f(5.2, 7.4, 6.0);
const INK_COLOR = vec3f(0.012, 0.007, 0.01);
const SCALD_TINT = vec3f(1.12, 0.62, 0.52);
const MAX_THICKNESS = 1.4;
const BLUR_SAMPLES = 12u;

// 0 刚开始，1 结束
struct Lens {
  ink: f32,
  scald: f32,
}

struct LensOutput {
  @location(0) color: vec4f,
  // 只用它的 a：盖住多少
  @location(1) motion: vec4f,
}

@group(1) @binding(0) var<uniform> lens: Lens;
@group(1) @binding(1) var background: texture_2d<f32>;

@fragment
fn lensFragment(input: FullscreenVertex) -> LensOutput {
  let aspect = frame.resolution.x * frame.inverseResolution.y;
  let centered = (input.uv * 2.0 - 1.0) * vec2f(aspect, 1.0) / length(vec2f(aspect, 1.0));
  let thickness = inkThickness(input.uv, centered, aspect);
  let e = 0.004;
  let slope = vec2f(
    inkThickness(input.uv + vec2f(e / aspect, 0.0), centered, aspect) - thickness,
    inkThickness(input.uv + vec2f(0.0, e), centered, aspect) - thickness,
  ) / e;

  // 四周变糊、发红
  let scald = pow(saturate(1.0 - lens.scald), 1.5) * smoothstep(0.25, 1.05, length(centered));
  let bent = input.uv + slope * vec2f(1.0 / aspect, 1.0) * 0.0007 * step(0.001, thickness);
  var color = blurred(bent, scald * 0.02, aspect, input.position.xy);
  color *= mix(vec3f(1.0), SCALD_TINT, scald);

  // 薄处透过来，发紫褐；厚处只剩墨自己的颜色和一点天光的反光
  let passed = exp(-INK_ABSORPTION * thickness);
  let sky = sampleIrradiance(frame.cameraPosition, vec3f(0.0, 1.0, 0.0));
  let normal = normalize(vec3f(-slope * 0.05, 1.0));
  let sheen = pow(saturate(dot(normal, normalize(vec3f(-0.25, -0.6, 0.75)))), 24.0) * step(0.02, thickness);
  color = color * passed + sky * (INK_COLOR * (1.0 - passed) + 0.05 * sheen);

  let covered = max(smoothstep(0.0, 0.05, thickness), step(0.002, scald));
  return LensOutput(vec4f(color * covered, covered), vec4f(0.0, 0.0, 0.0, smoothstep(0.1, 0.5, thickness)));
}

// 墨有多厚；0 是没有
fn inkThickness(uv: vec2f, centered: vec2f, aspect: f32) -> f32 {
  if (lens.ink >= 1.0) {
    return 0.0;
  }
  // 每一道淌得快慢不同
  let column = sampleShapeNoise(vec3f(uv.x * aspect * 4.0, 0.31, 0.7)).g;
  let slide = lens.ink * lens.ink * (0.06 + 0.5 * column);
  let flowing = vec2f(uv.x * aspect, uv.y - slide);
  let warp = sampleShapeNoise(vec3f(flowing * 1.7, 0.13)).rg - 0.5;
  let blots = sampleShapeNoise(vec3f(flowing * vec2f(3.4, 2.7) + warp * 1.1, 0.5));
  let streaks = sampleShapeNoise(vec3f(flowing.x * 9.0, flowing.y * 0.6, 0.9)).g;

  // 边上多，中间少；时间越久剩得越少，最后只有几滴
  let edge = smoothstep(0.2, 1.05, length(centered));
  let level = edge * 0.72 + blots.g * 0.8 + blots.a * 0.2 + (streaks - 0.5) * 0.7 * smoothstep(0.05, 0.5, lens.ink);
  let gone = 1.0 + 0.7 * smoothstep(0.3, 1.0, lens.ink);
  // 边缘清楚，往里很快就厚了
  let splash = smoothstep(0.0, 0.03, lens.ink);
  return MAX_THICKNESS * (1.0 - exp(-6.0 * max(level - gone, 0.0))) * splash;
}

fn blurred(uv: vec2f, radius: f32, aspect: f32, pixel: vec2f) -> vec3f {
  if (radius < 0.0005) {
    return textureSampleLevel(background, linearClamp, uv, 0.0).rgb;
  }
  let turn = interleavedGradientNoise(pixel, frame.frameIndex) * 6.2832;
  var sum = vec3f(0.0);
  for (var i = 0u; i < BLUR_SAMPLES; i++) {
    let offset = vogelDisk(i, BLUR_SAMPLES, turn) * radius * vec2f(1.0 / aspect, 1.0);
    sum += textureSampleLevel(background, linearClamp, uv + offset, 0.0).rgb;
  }
  return sum / f32(BLUR_SAMPLES);
}
