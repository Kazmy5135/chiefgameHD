import type { ContentLibrary, ModelAsset } from '#engine';
import {
  blockoutSchema,
  buildBlockout,
  compileMotions,
  type Motion,
  motionsSchema,
  Rig,
  rigSchema,
  Skeleton,
} from '../creatures/kit.ts';
import { actionsSchema, type HunterActions, type HunterConfig, hunterSchema } from './hunterSchema.ts';

/** 编译好的一个猎手。换一个猎手只换数据。 */
export interface HunterDefinition {
  readonly path: string;
  readonly config: HunterConfig;
  readonly actions: HunterActions;
  readonly rig: Rig;
  readonly motions: ReadonlyMap<string, Motion>;
}

export function hunterBlockout(content: ContentLibrary, path: string): ModelAsset {
  return buildBlockout(content.load(content.load(path, hunterSchema).blockout, blockoutSchema));
}

/** 读配置，对着骨架检查一遍：骨头、通道、动作名写错都在这里报出来。 */
export function loadHunter(
  content: ContentLibrary,
  path: string,
  model: Pick<ModelAsset, 'name' | 'nodes'>,
): HunterDefinition {
  const config = content.load(path, hunterSchema);
  const actions = content.load(config.actions, actionsSchema);
  const rig = new Rig(content.load(config.rig, rigSchema), new Skeleton(model));
  const motions = compileMotions(content.load(config.motions, motionsSchema), rig);
  for (const [name, action] of Object.entries(actions)) {
    const motion = motions.get(name);
    if (!motion) throw new Error(`${config.actions} 里的 ${name} 在 ${config.motions} 里没有姿态`);
    const { duration, loop } = motion.config;
    if (duration !== action.duration || loop !== action.loop) {
      throw new Error(`${name} 的时长或循环在 ${config.actions} 和 ${config.motions} 里不一致`);
    }
  }
  const used = [
    ...Object.values(config.postures).flatMap(({ stand, walk, run }) => [stand, walk, run]),
    ...config.overlays.map(({ motion }) => motion),
  ];
  for (const name of used) {
    if (name === undefined) continue;
    if (!motions.get(name)?.config.loop) throw new Error(`${path} 用的姿势 ${name} 不存在，或没写 loop`);
  }
  return { path, config, actions, rig, motions };
}
