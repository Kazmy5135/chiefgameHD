import type { Wall } from '../creature/holds.ts';
import { type Vec3, vec3 } from '../math/vector.ts';

/** 每次往外多看多远，米；要比提前拐弯的那段长。 */
const LOOKOUT = 1.6;
/** 看过一次知道靠着墙，接下来这么多次就不再试着往外看。 */
const PATIENCE = 30;

/**
 * 每个节点记着「这一片离墙都还远」：墙不会动，还在这一片里就不用再问墙。
 * 垂在拱当中的腕一步能省下几百次查询，结果和每次都查一样。
 */
export class Clearance {
  private readonly centers: Vec3[];
  private readonly isOpen: Uint8Array;
  private readonly waits: Uint8Array;

  constructor(count: number) {
    this.centers = Array.from({ length: count }, () => [0, 0, 0]);
    this.isOpen = new Uint8Array(count);
    this.waits = new Uint8Array(count);
  }

  /** 第 i 个节点在 point，离墙肯定超过 margin。 */
  covers(i: number, point: Readonly<Vec3>, radius: number, margin: number, walls: readonly Wall[]): boolean {
    const center = this.centers[i];
    const room = radius + LOOKOUT - margin;
    if (this.isOpen[i] && vec3.distance(point as Vec3, center) <= room) return true;
    if (this.waits[i] > 0) {
      this.waits[i]--;
      return false;
    }
    vec3.copy(point as Vec3, center);
    for (const wall of walls) wall.clear(center, radius + LOOKOUT);
    const isOpen = vec3.distance(center, point as Vec3) < 1e-6;
    this.isOpen[i] = isOpen ? 1 : 0;
    if (!isOpen) this.waits[i] = PATIENCE;
    return isOpen;
  }
}
