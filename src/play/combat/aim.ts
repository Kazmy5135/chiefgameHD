import {
  directionOf,
  distance,
  dot,
  headingOf,
  normalize,
  type ReadonlyVec3,
  sub,
  turnBetween,
  type Vec3,
  yawTo,
} from '../math.ts';
import type { Foe, HurtSphere } from '../scene/creatures.ts';
import type { Run } from '../run.ts';

/** 出手、甩钩从人身上多高的地方算。 */
export const CHEST = 1.3;

export interface Aimed {
  readonly foe: Foe;
  readonly sphere: HurtSphere;
}

/**
 * 准星对着的、钩得到的一处。镜头在人身后，所以从镜头看偏多少度，从人身上算多远。
 * eye 是镜头在哪；没有镜头（测试）就从人眼睛看。
 */
export function aimedAt(run: Run, eye: ReadonlyVec3): Aimed | undefined {
  const { range, assist, cable } = run.hunter.hook;
  const { yaw, pitch } = run.controls.intent;
  const forward = directionOf(yaw, pitch);
  const chest = chestOf(run);
  let best: Aimed | undefined;
  let bestScore = Infinity;
  for (const foe of run.foes.within(run.body.position, range)) {
    if (foe.isDead) continue;
    for (const sphere of foe.spheres()) {
      const reach = distance(sphere.position, chest) - sphere.radius;
      if (reach > (foe.isBoss ? Math.min(range * 1.3, cable) : range)) continue;
      const offset = sub(sphere.position, eye);
      const cosine = dot(normalize(offset), forward);
      const angle = Math.acos(Math.min(1, Math.max(-1, cosine)));
      // 大的东西对着边上也算对准
      const slack = Math.atan2(sphere.radius, Math.hypot(...offset));
      const miss = Math.max(0, angle - slack);
      if (miss > (assist * Math.PI) / 180) continue;
      const score = miss * 20 + reach * 0.1;
      if (score < bestScore) [best, bestScore] = [{ foe, sphere }, score];
    }
  }
  return best;
}

export function chestOf({ body }: Pick<Run, 'body'>): Vec3 {
  return [body.position[0], body.position[1] + CHEST, body.position[2]];
}

/** 一锤抡到的：每只怪取一处，近的、软的先算。 */
export function struckBy(run: Run, reach: number, arcDegrees: number): Aimed[] {
  const chest = chestOf(run);
  const heading = headingOf(run.facing);
  const halfArc = ((arcDegrees / 2) * Math.PI) / 180;
  return run.foes.within(run.body.position, reach).flatMap((foe) => {
    if (foe.isDead) return [];
    let best: HurtSphere | undefined;
    let bestScore = Infinity;
    for (const sphere of foe.spheres()) {
      const offset = sub(sphere.position, chest);
      const level = Math.hypot(offset[0], offset[2]);
      if (level - sphere.radius > reach || Math.abs(offset[1]) - sphere.radius > 1.5) continue;
      const angle = Math.abs(turnBetween(run.facing, yawTo(chest, sphere.position)));
      const slack = Math.atan2(sphere.radius, Math.max(level, 0.3));
      if (level > sphere.radius && angle - slack > halfArc) continue;
      const score =
        foe.softness(sphere.part) * -1.2 + level - sphere.radius - dot(normalize(offset), heading) * 0.4;
      if (score < bestScore) [best, bestScore] = [sphere, score];
    }
    return best ? [{ foe, sphere: best }] : [];
  });
}

/** 出手前往哪边转：想走的方向附近、够近的怪；没有就照原来的方向。 */
export function assistedYaw(run: Run, wanted: number): number {
  const { distance: range, angle } = run.hunter.hammer.assist;
  let best = wanted;
  let bestScore = Infinity;
  for (const foe of run.foes.within(run.body.position, range)) {
    if (foe.isDead) continue;
    for (const sphere of foe.spheres()) {
      const offset = sub(sphere.position, chestOf(run));
      const gap = Math.hypot(offset[0], offset[2]) - sphere.radius;
      if (gap > range || Math.abs(offset[1]) - sphere.radius > 1.5) continue;
      const yaw = yawTo(run.body.position, sphere.position);
      const turn = Math.abs(turnBetween(wanted, yaw));
      if (turn > (angle * Math.PI) / 180) continue;
      const score = turn + gap * 0.3;
      if (score < bestScore) [best, bestScore] = [yaw, score];
    }
  }
  return best;
}
