import { WorldMatrix, type World } from '#engine';
import { mat4, vec3 } from 'wgpu-matrix';
import { ExposureZone } from './components.ts';

/** 眼睛适应明暗的快慢，1/秒：进暗处慢，出来快。 */
const DARK_ADAPTATION = 0.9;
const LIGHT_ADAPTATION = 2.5;

/** 站在这一点该多曝几档；不在任何暗处就是 0。 */
export function exposureOffsetAt(world: World, position: readonly [number, number, number]): number {
  let offset = 0;
  for (const [, zone, { current }] of world.query(ExposureZone, WorldMatrix)) {
    const local = vec3.transformMat4(position, mat4.inverse(current));
    const isInside = zone.size.every((length, axis) => Math.abs(local[axis]) <= length / 2);
    if (isInside) offset = Math.max(offset, zone.offset);
  }
  return offset;
}

/** 过了 elapsed 秒，眼睛从 current 适应到哪儿了。 */
export function adaptExposure(current: number, target: number, elapsed: number): number {
  const rate = target > current ? DARK_ADAPTATION : LIGHT_ADAPTATION;
  return target + (current - target) * Math.exp(-rate * elapsed);
}
