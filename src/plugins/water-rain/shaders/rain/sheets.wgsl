// 远处的雨：几层套着相机的圆筒，上面画流动的细丝。圆筒有真实距离，所以会被房子挡住，
// 也按所在位置查挡雨深度图，远处的屋檐底下同样没有雨。
// check: SHADOW_SAMPLES=1
#include "plugins/water-rain/shaders/rain/rain_look.wgsl"

const SEGMENTS = 96u;
const ROWS = 16u;
const TAU = 6.2831853;

struct Sheet {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) light: vec3f,
  /** 沿圆周的米数。 */
  @location(2) around: f32,
  @location(3) @interpolate(flat) layer: u32,
}

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) layer: u32) -> Sheet {
  let quad = vertex / 6u;
  let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
  let grid = vec2f(vec2u(quad % SEGMENTS, quad / SEGMENTS) + corners[vertex % 6u]);
  let radius = rainLook.sheets[layer];
  let angle = grid.x / f32(SEGMENTS) * TAU;
  let height = (grid.y / f32(ROWS) * 2.0 - 1.0) * radius * 1.1;
  let world = frame.cameraPosition + vec3f(cos(angle) * radius, height, sin(angle) * radius);
  let light = scatteredLight(world, normalize(world - frame.cameraPosition), 1.0);
  return Sheet(frame.viewProjection * vec4f(world, 1.0), world, light, angle * radius, layer);
}

/** 一格一根，长短、位置、快慢都随机。返回这个像素被雨丝盖住多少。 */
fn streakCoverage(around: f32, height: f32, column: f32, seed: u32, pixel: f32, rain: f32) -> f32 {
  let index = floor(around / column);
  let chance = random4(bitcast<u32>(i32(index)), seed);
  let row = column * 22.0;
  let falling = (height + frame.time * rainLook.fallSpeed * (0.85 + 0.3 * chance.x)) / row + chance.y;
  let piece = random4(bitcast<u32>(i32(index)) ^ (bitcast<u32>(i32(floor(falling))) * 7919u), seed + 1u);
  if (piece.z >= rain) {
    return 0.0;
  }
  let across = (fract(around / column) - 0.2 - 0.6 * piece.x) * column;
  let halfWidth = max(rainLook.width, pixel * 0.7);
  let along = fract(falling);
  let body = smoothstep(0.1, 0.3, along) * smoothstep(0.75, 0.45, along);
  return exp(-across * across / (halfWidth * halfWidth)) * body * min(rainLook.width / halfWidth * 2.5, 1.0);
}

@fragment
fn fragmentMain(sheet: Sheet) -> @location(0) vec4f {
  let radius = rainLook.sheets[sheet.layer];
  let offset = sheet.world - frame.cameraPosition;
  let direction = offset.xz / radius;
  let slant = dot(rainSlant(), vec2f(-direction.y, direction.x));
  let around = sheet.around + offset.y * slant;
  let pixel = pixelWidth(sheet.world);
  let column = radius * 0.012;
  let rain = localRain(sheet.world);
  var coverage = streakCoverage(around, offset.y, column, sheet.layer * 16u, pixel, rain);
  coverage += streakCoverage(around + column * 0.37, offset.y, column * 0.61, sheet.layer * 16u + 8u, pixel, rain);
  // 抬头、低头看到圆筒两端时淡出。
  let ends = 1.0 - smoothstep(0.55, 1.0, abs(offset.y) / radius);
  let opacity = coverage * ends * rainLook.opacity * rainExposure(sheet.world);
  return vec4f(sheet.light * rainLook.color * opacity * rainLook.brightness * 0.7, opacity * 0.4);
}
