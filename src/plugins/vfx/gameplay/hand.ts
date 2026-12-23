import { ModelInstance, WorldMatrix, type World } from '#engine';
import type { HunterState, Position } from '#game';
import { vec3 } from 'wgpu-matrix';
import { socketOn } from './sockets.ts';

/** 模型还没有的时候，手离脚底多高，米。 */
const HAND_HEIGHT = 1.2;

/** 链子从哪放出去。骨头的位置是上一帧的，人走的那一段另外补上，链头才不会落在手后面。 */
export function handOf(world: World, hunter: HunterState): Position {
  const [x, y, z] = hunter.position;
  const socket = socketOn(world, hunter.entity, 'socket_hook');
  const feet = world.get(hunter.entity, WorldMatrix)?.current;
  if (!socket || !feet) return [x, y + HAND_HEIGHT, z];
  const { globals } = world.require(socket.entity, ModelInstance);
  const local = globals.subarray(socket.index * 16 + 12, socket.index * 16 + 15);
  const [sx, sy, sz] = vec3.transformMat4(local, world.require(socket.entity, WorldMatrix).current);
  return [x + sx - feet[12], y + sy - feet[13], z + sz - feet[14]];
}
