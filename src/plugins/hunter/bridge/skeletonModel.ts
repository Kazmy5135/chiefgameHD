import type { ContentLibrary, ModelGenerator } from '#engine';
import { z } from 'zod';
import { blockoutSchema, buildBlockout } from '../../creatures/kit.ts';

const params = z.strictObject({
  /** 方块骨架的配置，如 `hunters/barto/blockout`。 */
  config: z.string(),
});

/** 模型生成器：只有骨头、什么也不画的身体。正式模型穿在下面，武器、货物挂在它的节点上。 */
export function skeletonGenerator(content: ContentLibrary): ModelGenerator<typeof params> {
  return {
    params,
    build: ({ config }) => {
      const model = buildBlockout(content.load(config, blockoutSchema));
      return { ...model, nodes: model.nodes.map((node) => ({ ...node, primitives: [] })) };
    },
  };
}
