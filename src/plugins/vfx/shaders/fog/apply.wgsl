// 体素雾第三步：按深度盖到画面上。混合方式是「加上散射光，原来的颜色乘透过率」。
#include "engine/shaders/fog.wgsl"
#include "engine/shaders/fullscreen.wgsl"
#include "engine/shaders/gbuffer.wgsl"
#include "plugins/vfx/shaders/fog/atmosphere.wgsl"

@fragment
fn applyFogFragment(input: FullscreenVertex) -> @location(0) vec4f {
  let depth = textureLoad(gDepth, vec2u(input.position.xy), 0);
  let fog = sampleFogSmooth(input.uv, fogSliceFromDepth(viewDepthFromDepth(depth)));
  // 天空贴图里已经有远处的雾了，全盖上就是两层
  return mix(vec4f(0.0, 0.0, 0.0, 1.0), fog, select(1.0, atmosphere.skyFog, depth == 0.0));
}

// 横竖方向用三次 B 样条，四次线性采样拼成；体素比像素大得多，线性插值会看出格子
fn sampleFogSmooth(uv: vec2f, slice: f32) -> vec4f {
  let size = vec2f(textureDimensions(fogVolume).xy);
  let position = uv * size - 0.5;
  let cell = floor(position);
  let f = position - cell;
  let f2 = f * f;
  let f3 = f2 * f;
  let w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  let w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  let w3 = f3 / 6.0;
  let near = w0 + w1;
  let far = 1.0 - near;
  let uvNear = (cell - 0.5 + w1 / near) / size;
  let uvFar = (cell + 1.5 + w3 / far) / size;
  return near.x * near.y * sampleFogAt(uvNear, slice)
    + far.x * near.y * sampleFogAt(vec2f(uvFar.x, uvNear.y), slice)
    + near.x * far.y * sampleFogAt(vec2f(uvNear.x, uvFar.y), slice)
    + far.x * far.y * sampleFogAt(uvFar, slice);
}

fn sampleFogAt(uv: vec2f, slice: f32) -> vec4f {
  return textureSampleLevel(fogVolume, linearClamp, vec3f(uv, slice), 0.0);
}
