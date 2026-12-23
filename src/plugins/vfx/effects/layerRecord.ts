import { bakeCurves } from './curves.ts';
import { RecordLayout } from './gpuRecord.ts';
import type { Appearance, AppearanceKind, Emission, Motion } from './schema.ts';

/** 一层特效解析完引用之后的完整配置。 */
export interface ResolvedLayer {
  readonly name: string;
  readonly emission: Emission;
  readonly motion: Motion;
  readonly appearance: Appearance;
}

/** 编号与 shaders/lib/layer.wgsl 里的常量一致。 */
export const APPEARANCE_KINDS: Readonly<Record<AppearanceKind, number>> = {
  smoke: 0,
  spark: 1,
  liquid: 2,
  flame: 3,
  haze: 4,
  mote: 5,
  chunk: 6,
  slick: 7,
};
const SHAPES = { sphere: 0, disc: 1, box: 2, dome: 3 } as const;
const FLAG_SUSTAINED = 1;
const FLAG_OUTWARD = 2;
const COLLISIONS = { none: 0, slide: 1, bounce: 2, stick: 3 } as const;

/** 对应 WGSL 的 `struct Layer`。 */
export const layerLayout = new RecordLayout('Layer', {
  shapeSize: 'vec3f',
  shapeKind: 'u32',
  speed: 'vec2f',
  life: 'vec2f',
  size: 'vec2f',
  spin: 'vec2f',
  spreadCosine: 'f32',
  inheritVelocity: 'f32',
  flags: 'u32',
  gravity: 'f32',
  buoyancy: 'f32',
  cooling: 'f32',
  drag: 'f32',
  wind: 'f32',
  turbulenceStrength: 'f32',
  turbulenceFrequency: 'f32',
  turbulenceGrowth: 'f32',
  collisionMode: 'u32',
  collision: 'vec2f',
  kind: 'u32',
  strength: 'f32',
  look: 'vec4f',
  color: 'vec3f',
  flipbook: 'u32',
  curves: 'curves',
});

const RADIANS = Math.PI / 180;

export function writeLayer(
  target: ArrayBuffer,
  index: number,
  layer: ResolvedLayer,
  flipbookIndex: (name: string) => number,
): void {
  const { emission, motion, appearance } = layer;
  layerLayout.write(target, index * layerLayout.stride, {
    ...shapeFields(emission.shape),
    speed: emission.speed,
    life: emission.life,
    size: appearance.size,
    spin: motion.spin.map((degrees) => degrees * RADIANS),
    spreadCosine: Math.cos(emission.spread * RADIANS),
    inheritVelocity: emission.inheritVelocity,
    flags: (emission.sustain > 0 ? FLAG_SUSTAINED : 0) | (emission.aim === 'outward' ? FLAG_OUTWARD : 0),
    gravity: motion.gravity,
    buoyancy: motion.buoyancy,
    cooling: motion.cooling,
    drag: motion.drag,
    wind: motion.wind,
    turbulenceStrength: motion.turbulence.strength,
    turbulenceFrequency: 1 / motion.turbulence.scale,
    turbulenceGrowth: motion.turbulence.growth,
    collisionMode: COLLISIONS[motion.collision.mode],
    collision: collisionParameters(motion.collision),
    kind: APPEARANCE_KINDS[appearance.kind],
    ...lookFields(appearance),
    flipbook: appearance.kind === 'smoke' ? flipbookIndex(appearance.flipbook) : 0,
    curves: bakeCurves([
      appearance.sizeOverLife,
      appearance.opacityOverLife,
      'temperatureOverLife' in appearance ? appearance.temperatureOverLife : [[0, 1]],
    ]),
  });
}

function shapeFields(shape: Emission['shape']): { shapeKind: number; shapeSize: number[] } {
  const shapeKind = SHAPES[shape.type];
  switch (shape.type) {
    case 'sphere':
    case 'dome':
      return { shapeKind, shapeSize: [shape.radius, 0, 0] };
    case 'disc':
      return { shapeKind, shapeSize: [shape.radius, shape.inner, 0] };
    case 'box':
      return { shapeKind, shapeSize: shape.size.map((length) => length / 2) };
  }
}

function collisionParameters(collision: Motion['collision']): [number, number] {
  switch (collision.mode) {
    case 'bounce':
      return [collision.restitution, collision.friction];
    case 'stick':
      return [collision.flow, 0];
    default:
      return [0, 0];
  }
}

/** 各种外观共用三个槽：strength 是浓度或亮度，look 的四个数按 kind 解释，见 layer.wgsl。 */
function lookFields(look: Appearance): { strength: number; look: number[]; color: number[] } {
  const white = [1, 1, 1];
  switch (look.kind) {
    case 'smoke':
      return {
        strength: look.density,
        look: [look.erosion, look.anisotropy, 0, 0],
        color: look.color,
      };
    case 'spark':
      return { strength: look.luminance, look: [look.temperature, look.streak, 0, 0], color: white };
    case 'liquid':
      return { strength: 1, look: [look.roughness, look.streak, 0, 0], color: look.color };
    case 'flame':
      return {
        strength: look.luminance,
        look: [look.temperature, look.aspect, look.flicker, 0],
        color: white,
      };
    case 'chunk':
      return {
        strength: look.luminance,
        look: [look.temperature, look.roughness, 0, 0],
        color: look.color,
      };
    case 'slick':
      return { strength: 1, look: [look.tendrils, 0, 0, 0], color: look.color };
    case 'mote':
      return { strength: look.glint, look: [0, look.anisotropy, 0, 0], color: look.color };
    case 'haze':
      return { strength: look.strength, look: [0, 0, 0, 0], color: white };
  }
}
