import { mat4 } from 'wgpu-matrix';
import { describe, expect, it } from 'vitest';
import type { Batch } from '../src/engine/render/instances.ts';
import { stillCasters } from '../src/engine/render/shadowCasters.ts';
import { Frustum, lookAt, perspective } from '../src/engine/render/view.ts';

interface Caster {
  readonly entity: number;
  readonly position: readonly [number, number, number];
  readonly isMoving?: boolean;
  readonly castShadow?: boolean;
  readonly alphaMode?: string;
  readonly displaces?: boolean;
}

function batch({ entity, position, isMoving = false, ...look }: Caster): Batch {
  const { castShadow = true, alphaMode = 'opaque', displaces = false } = look;
  const primitive = { castShadow, material: { config: { alphaMode }, displaces } };
  const instances = [{ entity, index: 0, bounds: [...position, 0.5], isMoving }];
  return { primitive, instances } as unknown as Batch;
}

describe('局部灯阴影要不要重画', () => {
  // 灯在原点朝 -Z 照 8 米
  const matrix = mat4.multiply(perspective(Math.PI / 2, 1, 0.05), lookAt([0, 0, 0], [0, 0, -1]));
  const frustum = new Frustum(matrix, [0, 0, 0, 8]);
  const wall = batch({ entity: 1, position: [0, 0, -4] });
  const find = (...others: Caster[]): readonly unknown[] | undefined =>
    stillCasters([wall, ...others.map(batch)], frustum);

  it('只算照得到的、投影子的静物', () => {
    const lit = find(
      { entity: 2, position: [0, 0, 4] },
      { entity: 3, position: [0, 0, -9] },
      { entity: 4, position: [0, 0, -5], castShadow: false },
      { entity: 5, position: [0, 0, -5], alphaMode: 'blend' },
    );
    expect(lit).toEqual([1, wall.primitive]);
  });

  it('照得到的东西会动或会被风吹弯，就每帧重画', () => {
    expect(find({ entity: 2, position: [0, 0, -5], isMoving: true })).toBeUndefined();
    expect(find({ entity: 2, position: [0, 0, -5], displaces: true })).toBeUndefined();
  });

  it('照不到的会动也不用重画', () => {
    expect(find({ entity: 2, position: [0, 0, -9], isMoving: true })).toEqual([1, wall.primitive]);
  });
});
