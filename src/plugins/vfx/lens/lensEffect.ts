import { defineComponent, type Entity, type World } from '#engine';
import { z } from 'zod';

/** 各种镜头效果默认多少秒散掉。 */
const DURATIONS = { ink: 4, scald: 1 } as const;
type LensLook = keyof typeof DURATIONS;

/**
 * 糊在镜头上的东西。`active` 由假变真时从头开始：
 *   ink    被墨喷中：从边缘往中间盖住四成，有厚薄，往下淌，最后剩几滴
 *   scald  人被烫：四周发红变糊
 */
export const LensEffect = defineComponent(
  'LensEffect',
  z.strictObject({
    look: z.enum(['ink', 'scald']),
    active: z.boolean().default(true),
    /** 多少秒散掉；不写用这种效果自己的。 */
    duration: z.number().positive().optional(),
  }),
);

/** 各种效果走到哪了：0 刚开始，1 结束或没在播。 */
export type LensProgress = Readonly<Record<LensLook, number>>;

/** 记着每个 LensEffect 播了多久。同一种有几个时，按最新的算。 */
export class LensTimeline {
  private readonly ages = new Map<Entity, number>();

  advance(world: World, dt: number): LensProgress {
    const progress = { ink: 1, scald: 1 };
    const playing = new Set<Entity>();
    for (const [entity, { look, active, duration }] of world.query(LensEffect)) {
      if (!active) continue;
      playing.add(entity);
      const age = (this.ages.get(entity) ?? 0) + dt;
      this.ages.set(entity, age);
      progress[look] = Math.min(progress[look], age / (duration ?? DURATIONS[look]));
    }
    for (const entity of this.ages.keys()) if (!playing.has(entity)) this.ages.delete(entity);
    return progress;
  }

  reset(): void {
    this.ages.clear();
  }
}
