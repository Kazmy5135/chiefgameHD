import { defineComponent } from '#engine';
import { z } from 'zod';

/** 场景里有它才画水面。水面是无限平面，高度见场景的 levels。 */
export const WaterBody = defineComponent(
  'WaterBody',
  z.strictObject({
    /** content/ 下的水体配置，如 `water/scald_marsh`。 */
    profile: z.string(),
    /** 背风的范围，米：以实体为中心，这么近没有风纹，倒影保持完整。 */
    lee: z.number().min(0).default(0),
  }),
);

/** 这个世界下什么样的雨，一个场景最多一个；没有就是 `rain/none`。什么时候下、多大只听天气。 */
export const Rain = defineComponent(
  'Rain',
  z.strictObject({
    /** content/ 下的雨的配置，如 `rain/black_rain`。 */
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
    /** 往下扎进水面时溅不溅水；自己另有特效的不要。 */
    splashes: z.boolean().default(true),
  }),
);

/** 不管下没下雨都在渗水的地方：拱顶的石缝、刚出水的触腕、管子接头。水从实体的位置往下滴。 */
export const Seep = defineComponent(
  'Seep',
  z.strictObject({
    /** 0.15 是零星几滴，0.5 是断断续续的一串，1 是一小股。 */
    flow: z.number().min(0).max(1).default(0.4),
    /** 落到的地面多高，米；比水面低就落在水面上。 */
    ground: z.number().default(0),
  }),
);

/**
 * 从孔洞漏进来的光照在水面上的亮斑，把光纹反到周围的墙上，圆心取实体的位置。
 * 露天的主光自己会反（见 water.bounce），这里补的是孔太小、阴影图分不清的地方，如锅炉肚子。
 */
export const SunGleam = defineComponent(
  'SunGleam',
  z.strictObject({
    /** 亮斑多大，米。 */
    radius: z.number().positive(),
    /** 反出来的光散得多开：越小越散，米。 */
    spread: z.number().positive().default(4),
    /** 最远照到多少米。 */
    reach: z.number().positive().default(6),
    /** 反出来的光是主光的几倍，光纹的亮线再高几倍。 */
    strength: z.number().min(0).default(1),
  }),
);
