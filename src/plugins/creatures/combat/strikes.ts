import type { Target } from '../creature/surroundings.ts';
import { clamp } from '../math/scalar.ts';
import { rotate, type Vec3, vec3 } from '../math/vector.ts';
import type { HitWindow } from '../motion/motionSchema.ts';
import type { Pose } from '../rig/pose.ts';

/** 怪物打中了谁。 */
export interface Strike {
  readonly target: string;
  readonly damage: number;
  readonly kind: string;
  readonly position: Vec3;
  /** 把人推开的速度，世界坐标，米/秒。 */
  readonly push: Vec3;
  /** 抓住不放时是抓着它的骨头。 */
  readonly hold: string | undefined;
  /** 碰到了，但他正滚着，没打着。 */
  readonly evaded: boolean;
}

/** 攻击判定：命中球从上一步扫到这一步，出手再快也不会从人身上穿过去。同一次动作对同一个人只算一次。 */
export class Strikes {
  /** 打中过谁；持续伤害记着还要等几秒。 */
  private readonly landed = new Map<string, number>();
  private readonly trails = new Map<HitWindow, Vec3>();

  /** 换动作时清掉上一次的记录。 */
  reset(): void {
    this.landed.clear();
    this.trails.clear();
  }

  /** locate 给出命中球此刻的中心。 */
  update(
    windows: readonly HitWindow[],
    locate: (window: HitPlace) => Vec3,
    pose: Pose,
    targets: readonly Target[],
    dt: number,
  ): Strike[] {
    for (const [target, wait] of this.landed) {
      if (wait - dt <= 0) this.landed.delete(target);
      else this.landed.set(target, wait - dt);
    }
    for (const window of [...this.trails.keys()]) if (!windows.includes(window)) this.trails.delete(window);
    return windows.flatMap((window) => {
      const center = locate(window);
      const from = this.trails.get(window) ?? center;
      this.trails.set(window, center);
      return targets.flatMap((target) => {
        if (this.landed.has(target.id) || !touches(from, center, window.radius, target)) return [];
        this.landed.set(target.id, window.repeat ?? Infinity);
        const away = vec3.sub(target.position as Vec3, pose.originPosition);
        away[1] = 0;
        const push = vec3.scale(vec3.normalize(away), window.push);
        push[1] = window.up;
        const { damage, kind } = window;
        const hold = window.hold ? window.bone : undefined;
        const evaded = target.isEvading ?? false;
        return [{ target: target.id, damage, kind, position: center, push, hold, evaded }];
      });
    });
  }
}

export type HitPlace = Pick<HitWindow, 'bone' | 'offset' | 'drop'>;

export function hitCenter({ bone, offset }: Pick<HitWindow, 'bone' | 'offset'>, pose: Pose): Vec3 {
  const index = pose.skeleton.indexOf(bone);
  return vec3.add(
    pose.worldPosition[index],
    rotate(vec3.scale(offset, pose.worldScale[index]), pose.worldRotation[index]),
  );
}

const SWEEP_SAMPLES = 4;

function touches(from: Readonly<Vec3>, to: Readonly<Vec3>, radius: number, target: Target): boolean {
  for (let i = 1; i <= SWEEP_SAMPLES; i++) {
    const [x, y, z] = vec3.lerp(from as Vec3, to as Vec3, i / SWEEP_SAMPLES);
    const [px, py, pz] = target.position;
    const nearestY = clamp(y, py + target.radius, py + target.height - target.radius);
    if (Math.hypot(x - px, y - nearestY, z - pz) <= radius + target.radius) return true;
  }
  return false;
}
