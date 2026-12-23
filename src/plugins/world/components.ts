import { defineComponent, triple } from '#engine';
import { z } from 'zod';

/**
 * 怪物能待的位置：墙上的钉眼、管口、挂灯的梁。只是标记，不影响画面，由怪物行为读取。
 * 一个实体可以是一处，也可以是绕自己 +Y 均匀排的一圈；第一处在 +X 方向，要错开就转实体。
 */
export const Slot = defineComponent(
  'Slot',
  z.strictObject({
    /** 给谁用，和怪物配置里的 slot.kind 对应。 */
    kind: z.enum(['wall_rivet', 'roof_rivet', 'pipe_mouth', 'lamp_hook']),
    count: z.number().int().positive().default(1),
    /** 一圈的半径，米。只有一处时为 0。 */
    radius: z.number().min(0).default(0),
    /** 离开表面的方向：沿实体 +Y、-Y，或从圆心往外、往里。 */
    facing: z.enum(['up', 'down', 'out', 'in']).default('up'),
  }),
);

/** 走不进去的盒子：柱子、墙、木桶、锅炉腿。中心在实体原点，用 `isSolid` 查。 */
export const Solid = defineComponent('Solid', z.strictObject({ size: triple }));

/** 第一人称从这里开始走，面朝实体的 +Z。一个场景一个。 */
export const PlayerStart = defineComponent('PlayerStart', z.strictObject({}));
