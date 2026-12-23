import type { ContentLibrary } from '#engine';
import type { GameEvent } from '#game';
import { z } from 'zod';

/** 打中的是什么料，各有一套 `effects/hit_<料>`：铁溅火星，角质崩碎屑，肉出血沫，木头飞木屑。 */
export type HitMaterial = 'iron' | 'horn' | 'flesh' | 'wood';

/** 半边披着角质甲的部位写 plated：打在甲上是角质，打在没甲的那面是肉。 */
const material = z.enum(['iron', 'horn', 'flesh', 'wood', 'plated']);
/** 怪的名字 → 部位 → 料。部位末尾可以带 `*`，从上往下第一个对得上的算数。 */
const tableSchema = z.record(z.string(), z.record(z.string(), material));

type Hit = Pick<Extract<GameEvent, { type: 'hit' }>, 'creature' | 'part' | 'surface' | 'isWeakSpot'>;

export class PartMaterials {
  private readonly table: z.output<typeof tableSchema>;

  constructor(content: ContentLibrary, path = 'effects/reactions/materials') {
    this.table = content.load(path, tableSchema);
  }

  /** 弱点露出来了就是肉，不管外面是什么。表里没写的怪照玩法给的软硬算。 */
  of({ creature, part, surface, isWeakSpot }: Hit): HitMaterial {
    if (isWeakSpot) return 'flesh';
    const found = this.find(creature, part);
    if (found !== undefined && found !== 'plated') return found;
    return surface === 'shell' ? 'horn' : 'flesh';
  }

  /** 这个部位半边披着甲，打实了会掉甲。 */
  isPlated({ creature, part }: Pick<Hit, 'creature' | 'part'>): boolean {
    return this.find(creature, part) === 'plated';
  }

  private find(creature: string, part: string): z.output<typeof material> | undefined {
    const parts = Object.entries(this.table[creature] ?? {});
    return parts.find(([pattern]) => matches(pattern, part))?.[1];
  }
}

function matches(pattern: string, part: string): boolean {
  return pattern.endsWith('*') ? part.startsWith(pattern.slice(0, -1)) : part === pattern;
}
