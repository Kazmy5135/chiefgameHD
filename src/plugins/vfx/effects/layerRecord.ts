import { bakeCurves } from './curves.ts';
import { RecordLayout } from './gpuRecord.ts';
import type { Appearance, AppearanceKind } from './appearanceSchema.ts';
import type { Emission, Motion } from './schema.ts';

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
  coating: 8,
};
const SHAPES = { sphere: 0, disc: 1, box: 2, dome: 3 } as const;
const FLAG_SUSTAINED = 1;
const FLAG_OUTWARD = 2;
const FLAG_FOLLOW = 4;
const COLLISIONS = { none: 0, slide: 1, bounce: 2, stick: 3, splash: 4 } as const;
const PATTERNS = { crust: 0, frost: 1, seam: 2, scrape: 3, peel: 4 } as const;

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
  temperature: 'f32',
  roughness: 'f32',
  streak: 'f32',
  aspect: 'f32',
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
    flags: flagsOf(emission),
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
    ...looks(appearance),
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
      return [collision.flow, collision.spread];
    case 'splash':
      return [collision.scatter, collision.shrink];
    default:
      return [0, 0];
  }
}

function flagsOf({ sustain, aim, follow }: Emission): number {
  return (
    (sustain > 0 ? FLAG_SUSTAINED : 0) | (aim === 'outward' ? FLAG_OUTWARD : 0) | (follow ? FLAG_FOLLOW : 0)
  );
}

interface LookFields {
  readonly strength: number;
  readonly temperature: number;
  readonly roughness: number;
  readonly streak: number;
  readonly aspect: number;
  readonly look: readonly number[];
  readonly color: readonly number[];
}

/** 温度、粗糙度、拖影、长宽比各种外观通用；strength 是浓度或亮度，look 的几个数按 kind 解释，见 layer.wgsl。 */
function looks(appearance: Appearance): LookFields {
  const pick = (key: string, fallback: number): number =>
    key in appearance ? (appearance as unknown as Record<string, number>)[key] : fallback;
  return {
    temperature: pick('temperature', 300),
    roughness: pick('roughness', 1),
    streak: pick('streak', 0),
    aspect: pick('aspect', 1),
    color: 'color' in appearance ? appearance.color : [1, 1, 1],
    ...ownFields(appearance),
  };
}

function ownFields(look: Appearance): Pick<LookFields, 'strength' | 'look'> {
  const own = (strength: number, ...values: number[]): Pick<LookFields, 'strength' | 'look'> => ({
    strength,
    look: [...values, 0, 0, 0, 0].slice(0, 4),
  });
  switch (look.kind) {
    case 'smoke':
      return own(look.density, look.erosion, look.anisotropy, look.luminance);
    case 'spark':
    case 'chunk':
      return own(look.luminance);
    case 'flame':
      return own(look.luminance, look.flicker);
    case 'liquid':
      return own(1, look.clarity, look.tear);
    case 'slick':
      return own(1, look.tendrils);
    case 'coating':
      return own(look.luminance, PATTERNS[look.pattern]);
    case 'mote':
      return own(look.glint, 0, look.anisotropy);
    case 'haze':
      return own(look.strength);
  }
}
