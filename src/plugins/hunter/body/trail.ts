import {
  type Ground,
  type Pose,
  rotate,
  type Skeleton,
  Strand,
  type Vec3,
  vec3,
} from '../../creatures/kit.ts';
import type { HunterConfig } from '../hunterSchema.ts';

/** 自己几乎没有劲，全靠重力和惯性。 */
const LIMP = 0.98;
/** 比真的重一倍：铁链坠手，猛一转身也不会像鞭子一样抽过头顶。 */
const GRAVITY = 20;

/** 从钩尾拖到地上的铁链：手动它跟着甩，人走它在后面拖。 */
export class Trail {
  private readonly strand: Strand;
  private readonly bones: readonly number[];
  private settled = false;

  constructor(skeleton: Skeleton, { bones, count, radius, maxBend, drag }: HunterConfig['chain']) {
    const names = Array.from({ length: count }, (_, i) => `${bones}_${String(i + 1).padStart(2, '0')}`);
    this.bones = names.map((name) => skeleton.indexOf(name));
    this.strand = new Strand(skeleton, this.bones, skeleton.indexOf(`${bones}_tip`), {
      stiffness: [0.3, 0.3],
      damping: 0.2,
      drag,
      maxBend: [maxBend, maxBend],
      radius: [radius, radius],
      belly: [0, 0, 1],
    });
  }

  get points(): readonly Readonly<Vec3>[] {
    return this.strand.points;
  }

  reset(): void {
    this.settled = false;
  }

  update(pose: Pose, ground: Ground, dt: number): void {
    pose.updateBone(this.bones[0]);
    const shape = this.slack(pose, ground);
    if (!this.settled) this.strand.reset(shape);
    this.settled = true;
    const step = { limp: LIMP, gravity: GRAVITY, stretch: 1, ground };
    this.strand.update(shape, [0, -1, 0], step, dt);
    this.strand.write(pose, step);
  }

  /** 松着的样子：从手上垂到地面，剩下的摊在身后。 */
  private slack(pose: Pose, ground: Ground): Vec3[] {
    const start = [...pose.worldPosition[this.bones[0]]];
    const behind = rotate([0.25, 0, -1], pose.originRotation);
    const points = [start];
    const radius = this.strand.radii[0];
    for (const length of this.strand.lengths) {
      const from = points.at(-1)!;
      const floor = ground.project([from[0], pose.originPosition[1], from[2]]).position[1] + radius;
      const fall = Math.min(length, Math.max(0, from[1] - floor));
      const flat = Math.sqrt(length * length - fall * fall);
      points.push(vec3.addScaled([from[0], from[1] - fall, from[2]], vec3.normalize(behind), flat));
    }
    return points;
  }
}
