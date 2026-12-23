import { defineRuntimeComponent } from '#engine';

/** 引擎变换系统每帧写的世界矩阵（列主序）；previous 是上一帧的。 */
export const WorldMatrix = defineRuntimeComponent<{
  readonly current: ArrayLike<number>;
  readonly previous: ArrayLike<number>;
}>('WorldMatrix');

export function positionOf(matrix: ArrayLike<number>): [number, number, number] {
  return [matrix[12], matrix[13], matrix[14]];
}
