import { defineComponent, triple } from '#engine';
import { z } from 'zod';

/** 第一人称从这里开始走，面朝实体的 +Z。一个场景一个。 */
export const PlayerStart = defineComponent('PlayerStart', z.strictObject({}));

/** 比外面暗得多的地方：镜头进了这个盒子，曝光慢慢抬高 offset 档。中心在实体原点。 */
export const ExposureZone = defineComponent(
  'ExposureZone',
  z.strictObject({ size: triple, offset: z.number() }),
);
