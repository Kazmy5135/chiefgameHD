import { headingOf, planar, type ReadonlyVec3, yawTo } from '../math.ts';
import type { Foe } from '../scene/creatures.ts';

/** 从脚往上在这几个高度查身子有没有挨着。 */
const HEIGHTS = [0.5, 1.1];
/** 叠进去不到这么深算碰着了，走不进去；更深是它压到了人身上，让人穿过去，免得卡住，米。 */
const TOUCH = 0.4;
/** 往外挪多快，米/秒；快挪出来时按每步退回叠着的几成收住。 */
const EASE_OUT = 1.5;
const SETTLE = 0.4;
/** 离怪的脚下高低差这么多，就不算碰着它。 */
const LEVEL = 1.6;

/** 一个人的身子：脚在哪、多粗、正往哪走。 */
interface Walker {
  readonly feet: ReadonlyVec3;
  readonly radius: number;
  readonly velocity: ReadonlyVec3;
}

/**
 * 这一步该让怪的身子把人挤开多少，水平的；没挨着是空。
 * 它跳起来时不挡，不然落地会把人弹飞；死了也不挡，不然扛着肉会夹在尸体和瘫下来的腕中间出不去。
 */
export function crowdedBy(
  foe: Foe,
  { feet, radius, velocity }: Walker,
  dt: number,
): readonly [number, number] | undefined {
  if (foe.isDead || foe.tags.includes('leaping')) return undefined;
  let [x, z, deepest] = [0, 0, 0];
  const lean = (center: ReadonlyVec3, width: number): void => {
    const overlap = width + radius - planar(center, feet);
    if (overlap <= 0) return;
    const [right, , forward] = headingOf(yawTo(center, feet));
    x += right * overlap;
    z += forward * overlap;
    deepest = Math.max(deepest, overlap);
  };
  const { block } = foe.config;
  if (block > 0 && Math.abs(foe.position[1] - feet[1]) < LEVEL) lean(foe.position, block);
  for (const { position, radius: size } of foe.bulk()) {
    const widths = HEIGHTS.map((height) => size ** 2 - (position[1] - feet[1] - height) ** 2);
    const widest = Math.max(...widths);
    if (widest > 0) lean(position, Math.sqrt(widest));
  }
  const length = Math.hypot(x, z);
  if (length < 1e-3) return undefined;
  const [right, forward] = [x / length, z / length];
  const inward = deepest < TOUCH ? Math.max(0, -(velocity[0] * right + velocity[2] * forward)) : 0;
  const distance = Math.min(deepest * SETTLE, EASE_OUT * dt) + inward * dt;
  return [right * distance, forward * distance];
}
