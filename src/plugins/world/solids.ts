import { WorldMatrix, type World } from '#engine';
import { mat4, vec3 } from 'wgpu-matrix';
import { Solid } from './components.ts';

/** 某点在不在实心的盒子里。 */
export function isSolid(world: World, position: readonly [number, number, number]): boolean {
  for (const [, { size }, { current }] of world.query(Solid, WorldMatrix)) {
    const reach = Math.hypot(...size) / 2;
    // 先按水平距离粗筛，省掉大部分矩阵求逆
    if (Math.hypot(current[12] - position[0], current[14] - position[2]) > reach) continue;
    const local = vec3.transformMat4(position, mat4.inverse(current));
    if (size.every((length, axis) => Math.abs(local[axis]) <= length / 2)) return true;
  }
  return false;
}
