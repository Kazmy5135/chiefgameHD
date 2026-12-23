// 镜头和人之间的东西按网点透掉，露出人来。只有真的挡着的批次才用，见 sceneRenderer.ts。
#include "engine/render/shaders/instance_flags.wgsl"
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/sampling.wgsl"

// 离人这么近的不透：他手里的、背上的、肩上扛的，米
const KEPT_NEAR = vec2f(0.6, 1.1);
// 露出来的道在镜头这头多宽，米；贴着镜头的整片都透
const LENS_WIDTH = 0.35;
// 离镜头这么近的一律透：模型比挡镜头的盒子鼓一点，贴墙时镜头会陷进皮里，米
const LENS_GAP = vec2f(0.15, 0.28);
// 人自己的身子在中轴外这么宽以内，不算贴着镜头的墙，米
const BODY_WIDTH = vec2f(0.4, 0.5);
// 镜头离人胸口近过这么多，肩上扛的整件淡掉，米
const YIELD_NEAR = vec2f(1.2, 1.9);
// 灯上离镜头这么近的淡掉，米：灯罩半径 0.42，镜头进到灯心 0.6 米内时整盏都在 1 米以内
const LAMP_NEAR = vec2f(1.0, 1.3);

fn isSeenThrough(position: vec3f, pixel: vec2f, flags: u32) -> bool {
  let sight = frame.focus.xyz - frame.cameraPosition;
  let reach = max(length(sight), 1e-3);
  let ray = position - frame.cameraPosition;
  let along = dot(ray, sight) / reach;
  let aside = length(ray - sight * (along / reach));
  let width = mix(LENS_WIDTH, frame.focus.w, saturate(along / reach));
  let inFront = smoothstep(KEPT_NEAR.x, KEPT_NEAR.y, reach - along);
  // 他自己扛着的只整件淡，不在上面开洞
  let isCarried = (flags & INSTANCE_YIELDS_TO_HUNTER) != 0u;
  let opened = select(inFront * (1.0 - smoothstep(width * 0.75, width * 1.25, aside)), 0.0, isCarried);
  let carried = select(0.0, 1.0 - smoothstep(YIELD_NEAR.x, YIELD_NEAR.y, reach), isCarried);
  let isLamp = (flags & INSTANCE_YIELDS_TO_LENS) != 0u;
  let passed = select(0.0, 1.0 - smoothstep(LAMP_NEAR.x, LAMP_NEAR.y, length(ray)), isLamp);
  let yielded = max(carried, passed);
  let outside = smoothstep(BODY_WIDTH.x, BODY_WIDTH.y, length(position.xz - frame.focus.xz));
  let touching = outside * (1.0 - smoothstep(LENS_GAP.x, LENS_GAP.y, length(ray)));
  let share = max(max(opened, yielded), touching);
  return share > interleavedGradientNoise(pixel, frame.frameIndex);
}
