import type { Batch } from './instances.ts';
import type { RenderPrimitive } from './renderPrimitive.ts';
import type { Frustum } from './view.ts';

export function castsShadow({ castShadow, material }: RenderPrimitive): boolean {
  return castShadow && material.config.alphaMode !== 'blend';
}

/**
 * 这个视角的阴影里会画到哪些东西，依次是实体、网格、实体、网格……两次的结果逐项相同，画出来就一样。
 * 有会动的、会被风吹弯的就返回 undefined，每帧都得重画。
 */
export function stillCasters(batches: readonly Batch[], frustum: Frustum): readonly unknown[] | undefined {
  const casters: unknown[] = [];
  for (const { primitive, instances } of batches) {
    if (!castsShadow(primitive)) continue;
    for (const { entity, bounds, isMoving } of instances) {
      if (!frustum.intersects(bounds)) continue;
      if (isMoving || primitive.material.displaces) return undefined;
      casters.push(entity, primitive);
    }
  }
  return casters;
}
