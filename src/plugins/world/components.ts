import { defineComponent } from '#engine';
import { z } from 'zod';

/** 第一人称从这里开始走，面朝实体的 +Z。一个场景一个。 */
export const PlayerStart = defineComponent('PlayerStart', z.strictObject({}));
