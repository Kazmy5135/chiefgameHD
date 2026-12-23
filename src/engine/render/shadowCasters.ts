import type { Batch, InstanceList } from './instances.ts';
import type { RenderPrimitive } from './renderPrimitive.ts';
import type { Frustum } from './view.ts';

export function castsShadow({ castShadow, material }: RenderPrimitive): boolean {
  return castShadow && material.config.alphaMode !== 'blend';
}

/**
 * 这个视角的阴影里会画到哪些东西，依次是实体、网格、实体、网格……两次的结果逐项相同，画出来就一样。
 * 有会动的、会被风吹弯的就返回 undefined，每帧都得重画。casters 是 list 里投影子的那些。
 */
export function stillCasters(
  casters: readonly Batch[],
  { bounds, entities, moving }: Pick<InstanceList, 'bounds' | 'entities' | 'moving'>,
  frustum: Frustum,
): readonly unknown[] | undefined {
  const found: unknown[] = [];
  for (const { primitive, first, count } of casters) {
    for (let i = first; i < first + count; i++) {
      if (!frustum.intersectsAt(bounds, i * 4)) continue;
      if (moving[i] || primitive.material.displaces) return undefined;
      found.push(entities[i], primitive);
    }
  }
  return found;
}
