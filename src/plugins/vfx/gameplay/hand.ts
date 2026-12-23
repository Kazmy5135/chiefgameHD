import { ModelInstance, Parent, WorldMatrix, type World } from '#engine';
import type { HunterState, Position } from '#game';
import { vec3 } from 'wgpu-matrix';

/** 主角模型里拿钩的那只手。 */
const SOCKET = 'socket_hook';
/** 模型还没有的时候，手离脚底多高，米。 */
const HAND_HEIGHT = 1.2;

/** 链子从哪放出去。骨头的位置是上一帧的，人走的那一段另外补上，链头才不会落在手后面。 */
export function handOf(world: World, hunter: HunterState): Position {
  const [x, y, z] = hunter.position;
  const body = world.get(hunter.entity, WorldMatrix)?.current;
  for (const [entity, parent, { asset, globals }, matrix] of world.query(
    Parent,
    ModelInstance,
    WorldMatrix,
  )) {
    if (parent !== hunter.entity || !body) continue;
    const index = asset.nodes.findIndex(({ name }) => name === SOCKET);
    if (index < 0 || !world.get(entity, ModelInstance)) continue;
    const socket = globals.subarray(index * 16 + 12, index * 16 + 15);
    const [sx, sy, sz] = vec3.transformMat4(socket, matrix.current);
    return [x + sx - body[12], y + sy - body[13], z + sz - body[14]];
  }
  return [x, y + HAND_HEIGHT, z];
}
