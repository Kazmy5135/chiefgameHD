import { lerp } from '../math/scalar.ts';
import { type Vec3, vec3 } from '../math/vector.ts';
import { perpendicular } from '../modules/curve.ts';
import { boneNames, tipName } from '../modules/tentacleSchema.ts';
import type { BlockoutBone, BlockoutChain, BlockoutShape } from './blockoutSchema.ts';

/** 腹面那条浅色的，比腕身细多少、往外偏多少，按半径算。 */
const BELLY = { radius: 0.62, offset: 0.55 };

/** 把一串骨头展开成一根根的，节长按 taper 递减，总长正好从 at 到 to。 */
export function expandChain(name: string, chain: BlockoutChain): [string, BlockoutBone][] {
  const { at, to, count, taper, radius, material, belly, parent } = chain;
  const weights = Array.from({ length: count }, (_, i) => taper ** i);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const ends = weights.map((_, i) => weights.slice(0, i).reduce((sum, weight) => sum + weight, 0) / total);
  const point = (share: number): [number, number, number] =>
    vec3.lerp(at, to, share) as [number, number, number];
  const names = [...boneNames({ bones: name, count }), tipName({ bones: name })];
  const along = vec3.normalize(vec3.sub(to, at));
  return names.map((bone, i) => {
    const share = ends[i] ?? 1;
    const shapes: BlockoutShape[] = [];
    if (i < count) {
      const thick = lerp(...radius, i / count);
      const thin = lerp(...radius, (i + 1) / count);
      const next = point(ends[i + 1] ?? 1);
      shapes.push({ kind: 'limb', from: [0, 0, 0], to: next, radius: thick, tip: thin, sides: 6 });
      if (belly) shapes.push(underside(next, perpendicular(belly, along), [thick, thin]));
    }
    return [bone, { parent: i === 0 ? parent : names[i - 1], at: point(share), shapes, material }];
  });
}

function underside(next: Vec3, down: Vec3, [thick, thin]: readonly [number, number]): BlockoutShape {
  const shift = vec3.scale(down, thick * BELLY.offset) as [number, number, number];
  return {
    kind: 'limb',
    to: vec3.add(next, shift) as [number, number, number],
    from: shift,
    radius: thick * BELLY.radius,
    tip: thin * BELLY.radius,
    sides: 6,
    material: 'pale',
  };
}
