import type { Plugin } from '#engine';
import { blockoutSchema } from './blockout/blockoutSchema.ts';
import { buildBlockout } from './blockout/buildBlockout.ts';

/**
 * 怪物：行为状态机、程序动画。
 *
 * 目前只登记方块骨架生成器；模拟（CreatureSimulation）已经能独立跑，
 * 接进引擎要等 Transform、Animator 这些组件，接法见 README 的「接引擎」。
 */
export const creaturesPlugin: Plugin = {
  name: 'creatures',
  setup: ({ modelGenerators }) => {
    modelGenerators.register('creature_blockout', { params: blockoutSchema, build: buildBlockout });
  },
};
