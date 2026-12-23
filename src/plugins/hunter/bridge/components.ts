import { defineComponent, defineRuntimeComponent, type ModelAsset } from '#engine';
import { z } from 'zod';
import type { Pose, Retarget } from '../../creatures/kit.ts';
import type { Figure } from '../body/figure.ts';

/**
 * 主角的身体，挂在带 Model 的实体上，父实体是玩法里的人（HunterState.entity，脚底在原点、正前方 +Z）。
 * 子实体上的 Model 骨头同名就一起跟着动，正式模型这样穿上去。没在玩时原地站着。
 */
export const HunterBody = defineComponent(
  'HunterBody',
  z.strictObject({
    /** 总表，如 `hunters/barto/body`。 */
    definition: z.string(),
  }),
);

/** 引擎里的那一半：模拟的身子、这一帧画出来的姿态、换到各件模型上的对照。 */
export interface LiveBody {
  readonly figure: Figure;
  readonly rendered: Pose;
  readonly retargets: ReadonlyMap<ModelAsset, Retarget>;
}

export const Live = defineRuntimeComponent<LiveBody>('HunterBody.Live');
