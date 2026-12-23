import { defineComponent, type Plugin } from '#engine';
import { z } from 'zod';

/**
 * 主角的身体，挂在带 Model 的实体上，父实体是玩法里的人（HunterState.entity，脚底在原点、正前方 +Z）。
 * 这个插件每帧在 procedural 阶段照 `gameState(world)?.hunter` 摆姿势；位置和朝向归玩法，不要改。
 */
export const HunterBody = defineComponent('HunterBody', z.strictObject({}));

/** 主角的动作。 */
export const hunterPlugin: Plugin = {
  name: 'hunter',
  setup: (context) => {
    context.registerComponent(HunterBody);
  },
};
