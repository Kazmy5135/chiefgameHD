// 一层特效的固定参数，由 effects/layerRecord.ts 写入，字段顺序两边一致（单元测试核对）。
#include "engine/shaders/math.wgsl"

const SHAPE_SPHERE = 0u;
const SHAPE_DISC = 1u;
const SHAPE_BOX = 2u;
const SHAPE_DOME = 3u;

const COLLISION_NONE = 0u;
const COLLISION_SLIDE = 1u;
const COLLISION_BOUNCE = 2u;
const COLLISION_STICK = 3u;
const COLLISION_SPLASH = 4u;

const KIND_SMOKE = 0u;
const KIND_SPARK = 1u;
const KIND_LIQUID = 2u;
const KIND_FLAME = 3u;
const KIND_HAZE = 4u;
const KIND_MOTE = 5u;
const KIND_CHUNK = 6u;
const KIND_SLICK = 7u;
const KIND_COATING = 8u;

// 长明不灭（灯火）
const FLAG_SUSTAINED = 1u;
// 从中心朝出生点喷，而不是沿 +Y
const FLAG_OUTWARD = 2u;
// 出生以后跟着发射器走
const FLAG_FOLLOW = 4u;

const CURVE_SAMPLES = 16;

struct Layer {
  // 球、半球面：x 半径；圆盘：x 外径 y 内径；盒子：半边长
  shapeSize: vec3f,
  shapeKind: u32,
  speed: vec2f,
  life: vec2f,
  size: vec2f,
  spin: vec2f,
  // 偏离喷射方向最大角度的余弦
  spreadCosine: f32,
  inheritVelocity: f32,
  // FLAG_* 的组合
  flags: u32,
  gravity: f32,
  buoyancy: f32,
  cooling: f32,
  drag: f32,
  wind: f32,
  turbulenceStrength: f32,
  turbulenceFrequency: f32,
  turbulenceGrowth: f32,
  collisionMode: u32,
  // bounce：弹性、摩擦；stick：下流速度、在水面上摊开的直径；splash：溅起几成速度、小滴是几分之几
  collision: vec2f,
  kind: u32,
  // smoke：正中的光学厚度；spark、flame、chunk、coating：尼特；haze：偏移量；mote：反光倍数
  strength: f32,
  // 最热时的开尔文
  temperature: f32,
  roughness: f32,
  // 拖影等于多少秒里走过的路
  streak: f32,
  // 长和宽之比；coating：厚和直径之比
  aspect: f32,
  // smoke：碎边、前向散射、尼特；mote：空、前向散射；slick：细须长度；liquid：透明、扯碎；flame：闪烁；coating：PATTERN_*
  look: vec4f,
  color: vec3f,
  flipbook: u32,
  // x 大小、y 不透明度、z 温度，随寿命变化
  curves: array<vec4f, CURVE_SAMPLES>,
}

@group(1) @binding(60) var<storage, read> layers: array<Layer>;

fn hasFlag(layer: u32, flag: u32) -> bool {
  return (layers[layer].flags & flag) != 0u;
}

// life：0 刚生成，1 消失
fn sampleCurves(layer: u32, life: f32) -> vec4f {
  let position = saturate(life) * f32(CURVE_SAMPLES - 1);
  let index = min(u32(position), u32(CURVE_SAMPLES - 2));
  return mix(layers[layer].curves[index], layers[layer].curves[index + 1u], position - f32(index));
}
