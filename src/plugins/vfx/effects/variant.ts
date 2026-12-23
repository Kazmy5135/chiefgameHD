import type { Appearance } from './appearanceSchema.ts';
import type { ResolvedLayer } from './layerRecord.ts';
import type { EffectLight } from './lightSchema.ts';
import type { Emission, Motion, Variant } from './schema.ts';

type Pair = [number, number];

/**
 * 把一层放大缩小成另一层。时间默认跟着尺寸的平方根走：大的东西落得显慢，重力和阻力才对得上，
 * 两米的水花放大到九米看着还是水，不是慢动作。
 */
export function scaleLayer(layer: ResolvedLayer, variant: Variant): ResolvedLayer {
  const ratio = ratiosOf(variant);
  return {
    name: layer.name,
    emission: scaleEmission(layer.emission, ratio),
    motion: scaleMotion(layer.motion, ratio),
    appearance: scaleAppearance(layer.appearance, ratio, variant.tint),
  };
}

export function scaleLight(light: EffectLight, { scale, tint }: Variant): EffectLight {
  return {
    ...light,
    offset: triple(light.offset, scale),
    color: tinted(light.color, tint),
    // 离得远了，要一样亮就得按平方加
    intensity: light.intensity * scale * scale,
    range: light.range * scale,
    radius: light.radius * scale,
  };
}

interface Ratios {
  readonly length: number;
  readonly time: number;
  readonly speed: number;
  readonly acceleration: number;
  readonly amount: number;
}

function ratiosOf({ scale, time = Math.sqrt(scale), amount }: Variant): Ratios {
  return { length: scale, time, speed: scale / time, acceleration: scale / (time * time), amount };
}

function scaleEmission(emission: Emission, { length, time, speed, amount }: Ratios): Emission {
  return {
    ...emission,
    shape: scaleShape(emission.shape, length),
    rate: (emission.rate * amount) / time,
    bursts: emission.bursts.map((burst) => ({
      time: burst.time * time,
      count: Math.max(1, Math.round(burst.count * amount)),
    })),
    duration: emission.duration && emission.duration * time,
    life: pair(emission.life, time),
    speed: pair(emission.speed, speed),
    gust: { ...emission.gust, period: emission.gust.period * time },
  };
}

function scaleShape(shape: Emission['shape'], length: number): Emission['shape'] {
  switch (shape.type) {
    case 'box':
      return { ...shape, size: triple(shape.size, length) };
    case 'disc':
      return { ...shape, radius: shape.radius * length, inner: shape.inner * length };
    default:
      return { ...shape, radius: shape.radius * length };
  }
}

function scaleMotion(motion: Motion, { length, time, speed, acceleration }: Ratios): Motion {
  const { strength, scale, growth } = motion.turbulence;
  return {
    ...motion,
    gravity: motion.gravity * acceleration,
    buoyancy: motion.buoyancy * acceleration,
    cooling: motion.cooling * time,
    drag: motion.drag / time,
    turbulence: { strength: strength * speed, scale: scale * length, growth: growth * time },
    spin: pair(motion.spin, 1 / time),
  };
}

function scaleAppearance(look: Appearance, { length, time }: Ratios, tint: Variant['tint']): Appearance {
  const scaled = { ...look, size: pair(look.size, length) };
  if ('streak' in scaled) scaled.streak *= time;
  if ('color' in scaled) scaled.color = tinted(scaled.color, tint);
  return scaled;
}

function pair([min, max]: Pair, ratio: number): Pair {
  return [min * ratio, max * ratio];
}

function triple([x, y, z]: readonly number[], ratio: number): [number, number, number] {
  return [x * ratio, y * ratio, z * ratio];
}

function tinted(color: readonly number[], tint: readonly number[]): [number, number, number] {
  return [color[0] * tint[0], color[1] * tint[1], color[2] * tint[2]];
}
