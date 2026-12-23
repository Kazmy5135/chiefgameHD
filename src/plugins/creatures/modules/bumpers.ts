import { triple } from '#engine';
import { z } from 'zod';
import type { Ground } from '../creature/ground.ts';
import { rotate, unrotate, UP, type Vec3, vec3 } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';
import type { Skeleton } from '../rig/skeleton.ts';

/** 身上碰得到地的几处：压到地面就把身体托起来，不插进地里。蹲下、翻倒、摔下来都算。 */
export const bumpersSchema = z.strictObject({
  /** 托哪根骨头，全身都挂在它下面。 */
  body: z.string(),
  parts: z
    .array(
      z.strictObject({
        bone: z.string(),
        offset: triple.default([0, 0, 0]),
        /** 球，或者平躺在骨头 XZ 面里的一圈边，如灯帽的檐。 */
        shape: z.enum(['ball', 'rim']).default('ball'),
        radius: z.number().positive(),
        /** 软的能压扁多少，米。 */
        give: z.number().min(0).default(0),
        /** 自己能先往上缩多少，米；还不够才托身体。 */
        yield: z.number().min(0).default(0),
      }),
    )
    .min(1),
});

export type BumpersConfig = z.output<typeof bumpersSchema>;

export class Bumpers {
  private readonly body: number;
  private readonly parts: readonly (BumpersConfig['parts'][number] & { readonly index: number })[];

  constructor({ body, parts }: BumpersConfig, skeleton: Skeleton) {
    this.body = skeleton.indexOf(body);
    this.parts = parts.map((part) => ({ ...part, index: skeleton.indexOf(part.bone) }));
  }

  /** pose 的世界变换要先算好；动过以后重新算一遍。 */
  apply(pose: Pose, ground: Ground): void {
    let lift = 0;
    for (const part of this.parts) {
      const depth = this.sunk(part, pose, ground);
      if (depth <= 0) continue;
      const own = Math.min(depth, part.yield);
      raise(pose, part.index, own);
      lift = Math.max(lift, depth - own);
    }
    raise(pose, this.body, lift);
    pose.updateWorld();
  }

  /** 这一处的最低点陷进地里多深。 */
  private sunk(
    { index, offset, shape, radius, give }: Bumpers['parts'][number],
    pose: Pose,
    ground: Ground,
  ): number {
    const turn = pose.worldRotation[index];
    const center: Vec3 = vec3.add(pose.worldPosition[index], rotate(offset, turn));
    const upright = rotate(UP, turn)[1];
    const reach = shape === 'rim' ? radius * Math.sqrt(Math.max(0, 1 - upright ** 2)) : radius - give;
    return ground.project(center).position[1] + reach - center[1];
  }
}

/** 把一根骨头连同下面的往世界上方挪。 */
function raise(pose: Pose, bone: number, height: number): void {
  if (height <= 0) return;
  const parent = pose.skeleton.parents[bone];
  const rotation = parent < 0 ? pose.originRotation : pose.worldRotation[parent];
  vec3.addScaled(pose.shift[bone], unrotate(UP, rotation), height, pose.shift[bone]);
}
