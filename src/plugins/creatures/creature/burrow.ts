import type { Vec3 } from '../math/vector.ts';
import { pushOut } from '../modules/collide.ts';
import type { Wall } from './holds.ts';
import type { Box } from './surroundings.ts';

/** 身子比骨节的半径再离墙远一些：梢上的嘴和两侧的腿还要往外伸，米。 */
const SPARE = 0.12;

/** 长条身子整条都被柱子和墙挡着；从管子里、墙洞里钻出来的，尾巴没全出来以前，不拿那几块挡它。 */
export class Burrow {
  private readonly around = new Set<Box>();

  /** 还有一截身子在墙里。 */
  get halfway(): boolean {
    return this.around.size > 0;
  }

  /** 这一步挡得住身子的墙。inside 是正钻着，什么都不挡；points 是身上各处。 */
  outside(solids: readonly Box[], points: readonly Readonly<Vec3>[], inside: boolean): Wall[] {
    for (const box of solids) {
      if (!inside && !this.around.has(box)) continue;
      if (points.some((point) => pushOut([...point], 0, box))) this.around.add(box);
      else this.around.delete(box);
    }
    if (inside) return [];
    return solids
      .filter((box) => !this.around.has(box))
      .map((box) => ({ clear: (position, margin) => void pushOut(position, margin + SPARE, box) }));
  }
}
