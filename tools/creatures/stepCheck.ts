import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import type { Ground } from '../../src/plugins/creatures/creature/ground.ts';
import { type Box, intoBox } from '../../src/plugins/creatures/creature/surroundings.ts';
import { horizontalDistance, type Vec3, vec3 } from '../../src/plugins/creatures/math/vector.ts';

export interface Worst {
  /** 米。 */
  readonly amount: number;
  /** 第几秒，哪根骨头。 */
  readonly time: number;
  readonly bone: string;
}

/** 只是坐标标记，不是看得见的东西。 */
const MARKER = /^root$|socket|_goal/;
/** 台沿旁边这几圈里有低的地方，就只算陷进台沿这么多，米。 */
const RINGS = [0.05, 0.1, 0.2, 0.3] as const;
const BEARINGS = 8;
/** 站在台边时脚下的地面照身子和骨头里高的那个找，再高出这么多，米。 */
const EYE = 0.2;

/** 盯着一只怪的骨架：陷进地面、陷进柱子墙板、踩住的脚打滑，各记每根骨头最厉害的一次。 */
export class StepCheck {
  readonly sunk = new Map<string, Worst>();
  readonly blocked = new Map<string, Worst>();
  readonly slipped = new Map<string, Worst>();
  private readonly planted = new Map<string, Vec3>();
  private readonly ground: Ground;
  private readonly solids: readonly Box[];

  constructor(ground: Ground, solids: readonly Box[] = []) {
    this.ground = ground;
    this.solids = solids;
  }

  /** 每个固定步之后调一次。 */
  observe({ pose, mover, legs, definition, tags, emerging }: Creature, time: number): void {
    // 躲在管子、墙里和正往外钻的，身子本来就在盒子里
    const isInWall = emerging || tags.includes('hidden');
    pose.skeleton.names.forEach((bone, i) => {
      if (MARKER.test(bone)) return;
      const point = pose.worldPosition[i];
      raise(this.sunk, { amount: this.depthInGround(point, mover.position[1]), time, bone });
      if (!isInWall) raise(this.blocked, { amount: this.depthInSolids(point), time, bone });
    });
    for (const { id, swing, airborne } of legs?.gait.feet ?? []) {
      const bone = definition.rig.legs.get(id)?.foot ?? id;
      const point = pose.worldPosition[pose.skeleton.indexOf(bone)];
      const before = this.planted.get(id);
      if (swing || airborne) {
        this.planted.delete(id);
        continue;
      }
      if (before) raise(this.slipped, { amount: horizontalDistance(point, before), time, bone });
      this.planted.set(id, [...point]);
    }
  }

  /** 低于地面多少；贴着台沿往旁边挪一点就出来的，只算要挪的那点。 */
  private depthInGround([x, y, z]: Readonly<Vec3>, body: number): number {
    const eye = Math.max(y, body) + EYE;
    const heightAt = (px: number, pz: number): number => this.ground.project([px, eye, pz]).position[1];
    const depth = Math.max(0, heightAt(x, z) - y);
    const out = RINGS.find(
      (ring) =>
        ring < depth &&
        Array.from({ length: BEARINGS }, (_, i) => (i / BEARINGS) * 2 * Math.PI).some(
          (angle) => heightAt(x + Math.cos(angle) * ring, z + Math.sin(angle) * ring) <= y,
        ),
    );
    return out ?? depth;
  }

  private depthInSolids(point: Readonly<Vec3>): number {
    return Math.max(
      0,
      ...this.solids.map((box) => {
        const local = intoBox(box, point);
        const outer = vec3.sub(box.max as Vec3, local);
        const inner = vec3.sub(local, box.min as Vec3);
        return Math.min(...outer, ...inner);
      }),
    );
  }
}

function raise(worst: Map<string, Worst>, next: Worst): void {
  if (next.amount > (worst.get(next.bone)?.amount ?? 0)) worst.set(next.bone, next);
}

/** 超过 limit 米的，最厉害的在前。 */
export function over(worst: ReadonlyMap<string, Worst>, limit: number): Worst[] {
  return [...worst.values()].filter(({ amount }) => amount > limit).sort((a, b) => b.amount - a.amount);
}
