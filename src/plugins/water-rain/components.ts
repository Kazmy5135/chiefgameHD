import { defineComponent } from '#engine';
import { z } from 'zod';

/** 场景里有它才画水面。水面永远是 y = 0 的无限平面，高矮由场景物件去配。 */
export const WaterBody = defineComponent(
  'WaterBody',
  z.strictObject({
    /** content/ 下的水体配置，如 `water/scald_marsh`。 */
    profile: z.string(),
  }),
);

/** 水面上翻滚冒泡的地方，圆心取实体的位置。 */
export const BoilSpot = defineComponent(
  'BoilSpot',
  z.strictObject({
    radius: z.number().positive(),
    strength: z.number().min(0).max(1).default(1),
  }),
);

/** 会推开水的东西：蟹腿、人的小腿、触腕尖。挂在贴近水面的骨骼实体上。 */
export const WaterDisturber = defineComponent(
  'WaterDisturber',
  z.strictObject({
    radius: z.number().positive(),
    /** 实体原点高出水面多少米以内仍算碰到水。 */
    reach: z.number().min(0).default(0.3),
    /** 1 表示把扫过的水全推起来。 */
    strength: z.number().min(0).default(1),
  }),
);
