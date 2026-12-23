// 镜头和人之间的东西按网点透掉，露出人来。只有真的挡着的批次才用，见 sceneRenderer.ts。
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/sampling.wgsl"

// 离人这么近的不透：他手里的、背上的、肩上扛的，米
const KEPT_NEAR = vec2f(0.6, 1.1);
// 露出来的道在镜头这头多宽，米；贴着镜头的整片都透
const LENS_WIDTH = 0.35;

fn isSeenThrough(position: vec3f, pixel: vec2f) -> bool {
  let sight = frame.focus.xyz - frame.cameraPosition;
  let reach = max(length(sight), 1e-3);
  let ray = position - frame.cameraPosition;
  let along = dot(ray, sight) / reach;
  let aside = length(ray - sight * (along / reach));
  let width = mix(LENS_WIDTH, frame.focus.w, saturate(along / reach));
  let inFront = smoothstep(KEPT_NEAR.x, KEPT_NEAR.y, reach - along);
  let share = inFront * (1.0 - smoothstep(width * 0.75, width * 1.25, aside));
  return share > interleavedGradientNoise(pixel, frame.frameIndex);
}
