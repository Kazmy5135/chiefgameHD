import { singleNodeModel, type MeshPrimitive, type ModelGenerator } from '#engine';
import { z } from 'zod';
import { ball, block, eyeball, flame, porthole, ropeCoil, tuft } from './shapes.ts';

const SHAPES = { ball, block, eyeball, flame, porthole, ropeCoil, tuft } satisfies Record<
  string,
  () => MeshPrimitive[]
>;

/** 看材质用的样件，带全套遮罩顶点色；`content/scenes/material_gallery.json` 用它陈列。 */
const params = z.strictObject({ shape: z.enum(Object.keys(SHAPES) as (keyof typeof SHAPES)[]) });

export const materialSample: ModelGenerator<typeof params> = {
  params,
  build: ({ shape }) => singleNodeModel(`material_sample_${shape}`, SHAPES[shape]()),
};
